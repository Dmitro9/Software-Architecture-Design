import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { BookingCreatedEventMessage } from "./event-schema.js";

export interface NotificationRow {
  id: number;
  event_id: string;
  booking_id: string;
  room_id: string;
  user_id: string;
  created_at: string;
}

export class NotificationStorage {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS processed_events (
        event_id TEXT PRIMARY KEY,
        processed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL UNIQUE,
        booking_id TEXT NOT NULL,
        room_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  /**
   * Атомарно зберігає event_id та бізнес-результат в одній транзакції SQLite.
   * Повертає true, якщо подію оброблено вперше; false, якщо це дублікат.
   */
  public saveNotificationAtomic(event: BookingCreatedEventMessage): boolean {
    const tx = this.db.transaction((ev: BookingCreatedEventMessage): boolean => {
      const existing = this.db
        .prepare("SELECT event_id FROM processed_events WHERE event_id = ?")
        .get(ev.event_id);

      if (existing) {
        return false; // Дублікат
      }

      const now = new Date().toISOString();
      this.db
        .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?)")
        .run(ev.event_id, now);

      this.db
        .prepare(
          `INSERT INTO notifications (event_id, booking_id, room_id, user_id, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(ev.event_id, ev.booking_id, ev.payload.room_id, ev.payload.user_id, now);

      return true;
    });

    return tx(event);
  }

  public getNotifications(): NotificationRow[] {
    return this.db.prepare("SELECT * FROM notifications ORDER BY id ASC").all() as NotificationRow[];
  }

  public getProcessedEventIds(): string[] {
    const rows = this.db.prepare("SELECT event_id FROM processed_events").all() as {
      event_id: string;
    }[];
    return rows.map((r) => r.event_id);
  }

  public clearAll(): void {
    this.db.exec("DELETE FROM notifications; DELETE FROM processed_events;");
  }

  public close(): void {
    this.db.close();
  }
}