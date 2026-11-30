import amqp, { ChannelModel, ConfirmChannel, ConsumeMessage } from "amqplib";
import { validateBookingCreatedEvent } from "./event-schema.js";
import { DLQ_QUEUE, MAIN_QUEUE, setupTopology } from "./publisher.js";
import { NotificationStorage } from "./storage.js";

export interface ConsumerFaultHooks {
  failBeforeCommitTimes?: number;
  crashAfterCommitBeforeAck?: boolean;
}

export class NotificationConsumer {
  private conn!: ChannelModel;
  private channel!: ConfirmChannel;
  public readonly logs: string[] = [];

  constructor(
    private readonly amqpUrl: string,
    private readonly storage: NotificationStorage,
    private readonly maxRetries = 3,
    private readonly retryDelayMs = 150
  ) {}

  public async start(hooks: ConsumerFaultHooks = {}): Promise<void> {
    this.conn = await amqp.connect(this.amqpUrl);
    this.channel = await this.conn.createConfirmChannel();
    await setupTopology(this.channel);
    await this.channel.prefetch(1);

    await this.channel.consume(
      MAIN_QUEUE,
      async (msg) => {
        if (!msg) return;
        await this.handleMessage(msg, hooks);
      },
      { noAck: false }
    );
  }

  private async sendToDlq(msg: ConsumeMessage, reason: string, eventId = "unknown"): Promise<void> {
    this.channel.sendToQueue(
      DLQ_QUEUE,
      Buffer.from(
        JSON.stringify({
          reason,
          event_id: eventId,
          failed_at: new Date().toISOString(),
          original_body: msg.content.toString("utf-8"),
        }),
        "utf-8"
      ),
      { persistent: true }
    );
    await this.channel.waitForConfirms();
    this.logs.push(`[event:${eventId}] SENT_TO_DLQ (${reason})`);
  }

  private async handleMessage(msg: ConsumeMessage, hooks: ConsumerFaultHooks): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(msg.content.toString("utf-8"));
    } catch {
      await this.sendToDlq(msg, "Invalid JSON");
      this.channel.ack(msg);
      return;
    }

    let event;
    try {
      event = validateBookingCreatedEvent(parsed);
    } catch (err) {
      await this.sendToDlq(msg, (err as Error).message);
      this.channel.ack(msg);
      return;
    }

    // Спроби обробки з обмеженою кількістю повторів при тимчасових помилках
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        if (hooks.failBeforeCommitTimes && hooks.failBeforeCommitTimes > 0) {
          hooks.failBeforeCommitTimes -= 1;
          throw new Error("Simulated transient error before DB commit");
        }

        const inserted = this.storage.saveNotificationAtomic(event);
        this.logs.push(
          `[event:${event.event_id}] DB_COMMIT (${inserted ? "NEW" : "DUPLICATE_IGNORED"})`
        );

        if (hooks.crashAfterCommitBeforeAck) {
          hooks.crashAfterCommitBeforeAck = false;
          this.logs.push(`[event:${event.event_id}] CRASH_AFTER_COMMIT_BEFORE_ACK`);
          // Імітуємо обрив процесу до ACK (повідомлення повернеться в чергу RabbitMQ)
          await this.conn.close();
          return;
        }

        this.channel.ack(msg);
        this.logs.push(`[event:${event.event_id}] ACK_SENT`);
        return;
      } catch (err) {
        const message = (err as Error).message;
        this.logs.push(`[event:${event.event_id}] ATTEMPT_${attempt}_FAILED (${message})`);
        if (attempt < this.maxRetries) {
          await new Promise((r) => setTimeout(r, this.retryDelayMs));
        } else {
          await this.sendToDlq(msg, `Max retries exceeded: ${message}`, event.event_id);
          this.channel.ack(msg);
        }
      }
    }
  }

  public async stop(): Promise<void> {
    try {
      await this.channel?.close();
    } catch {}
    try {
      await this.conn?.close();
    } catch {}
  }
}
