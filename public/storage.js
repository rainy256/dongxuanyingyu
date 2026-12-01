import { uid } from "./common.js";
import { api, notify } from "./common.js";
const device = uid();
let last = 0;
export class Records {
  constructor(user) {
    this.user = user;
    this.unsaved = new Set();
    this.cursorKey = "shiti.cursor." + user?.id;
    this.retryCount = 0;
    this.prefix = "shiti.3." + (user?.id || "guest") + "/";
    this.rows = new Map();
    this.pending = new Set();
    this._status = user ? "等待同步" : "保存在此设备";
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(this.prefix)) {
          const r = JSON.parse(localStorage.getItem(k));
          this.rows.set(r.key, r);
          if (r.dirty) this.pending.add(r.key);
        }
      }
    } catch {
      notify("无法读取部分本地记录");
    }
  }
  get status() {
    return this.unsaved.size
      ? "部分记录未保存到此设备，可导出备份"
      : this._status;
  }
  set status(message) {
    this._status = message;
    document.dispatchEvent(new Event("shiti-sync"));
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.retry);
  }
  get(key) {
    return this.rows.get(key)?.value;
  }
  persist(r) {
    this.rows.set(r.key, r);
    try {
      localStorage.setItem(this.prefix + r.key, JSON.stringify(r));
      this.unsaved.delete(r.key);
    } catch {
      this.unsaved.add(r.key);
      this.status = this._status;
      notify("设备存储空间不足，本次更改未写入本地");
    }
  }
  set(key, value) {
    const t = Math.max(
      Date.now(),
      last + 1,
      1 + Number(this.rows.get(key)?.stamp.slice(0, 13) || 0),
    );
    last = t;
    const row = {
      key,
      value: structuredClone(value),
      stamp: String(t) + "-" + device,
      dirty: !!this.user,
    };
    this.persist(row);
    if (this.user) {
      this.pending.add(key);
      this.status = "有待同步记录";
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.sync(false).catch(() => {}), 900);
    }
  }
  async sync(pull = true) {
    if (!this.user || this.stopped) return;
    if (pull) this.wantPull = true;
    if (!this.inflight) this.inflight = this.drain();
    return this.inflight;
  }
  async drain() {
    try {
      this.status = "正在同步";
      do {
        await this.push();
        if (this.wantPull && !this.stopped) {
          this.wantPull = false;
          try {
            await this.pull();
          } catch (e) {
            this.wantPull = true;
            throw e;
          }
        }
      } while (!this.stopped && (this.pending.size || this.wantPull));
      this.retryCount = 0;
      clearTimeout(this.retry);
      this.status = this.pending.size ? "有待同步记录" : "已同步";
    } catch (e) {
      this.status =
        e.status === 401 ? "登录已过期，重新登录后可继续同步" : "同步未完成";
      if (
        !this.stopped &&
        navigator.onLine &&
        ![401, 403, 409].includes(e.status) &&
        this.retryCount < 3
      ) {
        clearTimeout(this.retry);
        this.retry = setTimeout(
          () => this.sync().catch(() => {}),
          1000 * 2 ** this.retryCount++,
        );
      }
      throw e;
    } finally {
      this.inflight = null;
    }
  }
  async push() {
    // Each read and write binds the intended account ID to the authenticated session.
    while (!this.stopped && this.pending.size) {
      const rows = [];
      let bytes = 0;
      for (const key of this.pending) {
        const r = this.rows.get(key);
        const size = new TextEncoder().encode(JSON.stringify(r)).length;
        if (rows.length && (bytes + size > 800000 || rows.length === 60)) break;
        rows.push(r);
        bytes += size;
      }
      const ack = await api("/api/learning", { userId: this.user.id, rows });
      const final = new Map((ack.final || []).map((r) => [r.key, r]));
      for (const r of rows)
        if (this.rows.get(r.key) === r) {
          this.pending.delete(r.key);
          this.persist({ ...(final.get(r.key) || r), dirty: false });
        }
    }
  }
  async pull() {
    let cursor = Number(localStorage.getItem(this.cursorKey) || 0);
    while (!this.stopped) {
      const page = await api(
        "/api/learning?user=" +
          encodeURIComponent(this.user.id) +
          "&cursor=" +
          cursor,
      );
      for (const r of page.rows) {
        const local = this.rows.get(r.key);
        if (
          !local ||
          local.stamp < r.stamp ||
          (r.key.startsWith("result:") && !local.dirty)
        ) {
          this.persist(r);
          this.pending.delete(r.key);
        }
      }
      cursor = page.cursor;
      if (!this.unsaved.size) {
        try {
          localStorage.setItem(this.cursorKey, String(cursor));
        } catch {
          /* Replay this page on the next visit. */
        }
      }
      if (!page.more) break;
    }
  }
}
export function mergeGuest(account, guest) {
  // Keep both rounds addressable; fill unanswered questions in the account's active practice.
  for (const r of guest.rows.values()) {
    if (!r.key.startsWith("run:")) continue;
    const src = r.value,
      dst = account.get(r.key);
    const history = "history:" + src.id;
    if (!account.get(history))
      account.set(history, { scope: r.key, round: src });
    if (!dst || src.id === dst.id || r.key.endsWith(":exam")) continue;
    for (const id of src.order) {
      const v = guest.get("pick:" + src.id + ":" + id);
      const key = "pick:" + dst.id + ":" + id;
      if (v != null && account.get(key) == null && dst.order.includes(id))
        account.set(key, v);
    }
  }
  for (const r of guest.rows.values()) {
    if (r.key.startsWith("nav:") || account.rows.has(r.key)) continue;
    account.set(r.key, r.value);
  }
}
