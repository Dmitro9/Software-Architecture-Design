import amqp, { ChannelModel, ConfirmChannel } from "amqplib";

export const EXCHANGE_NAME = "campusroom.events";
export const MAIN_QUEUE = "campusroom.bookings.q";
export const DLQ_QUEUE = "campusroom.bookings.dlq";
export const ROUTING_KEY = "booking.created";

export async function setupTopology(ch: ConfirmChannel): Promise<void> {
  await ch.assertExchange(EXCHANGE_NAME, "direct", { durable: true });
  await ch.assertQueue(MAIN_QUEUE, { durable: true });
  await ch.assertQueue(DLQ_QUEUE, { durable: true });
  await ch.bindQueue(MAIN_QUEUE, EXCHANGE_NAME, ROUTING_KEY);
}

export class BookingEventPublisher {
  private conn!: ChannelModel;
  private channel!: ConfirmChannel;

  constructor(private readonly amqpUrl: string) {}

  public async connect(): Promise<void> {
    this.conn = await amqp.connect(this.amqpUrl);
    this.channel = await this.conn.createConfirmChannel();
    await setupTopology(this.channel);
  }

  public async publishRaw(payload: unknown): Promise<void> {
    const content = Buffer.from(
      typeof payload === "string" ? payload : JSON.stringify(payload),
      "utf-8"
    );
    this.channel.publish(EXCHANGE_NAME, ROUTING_KEY, content, {
      persistent: true,
      contentType: "application/json",
    });
    await this.channel.waitForConfirms();
  }

  public async close(): Promise<void> {
    await this.channel?.close();
    await this.conn?.close();
  }
}