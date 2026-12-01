import { uid } from "./common.js";
import { api, notify } from "./common.js";
const device = uid();
let last = 0;
export class Records {
  constructor(user) {
    this.user = user;
    this.prefix = "shiti.3." + (user?.id || "guest") + "/";
    this.rows = new Map();
    this.pending = new Set();
    this.status = user ? "等待同步" : "保存在此设备";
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
  get(key) {
    return this.rows.get(key)?.value;
  }
  persist(r) {
    this.rows.set(r.key, r);
    try {
      localStorage.setItem(this.prefix + r.key, JSON.stringify(r));
    } catch {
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
      value,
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
    if (!this.user) return;
    if (this.inflight) return this.inflight;
    this.inflight = this.exchange(pull)
      .then(() => {
        this.status = this.pending.size ? "有待同步记录" : "已同步";
      })
      .catch((e) => {
        this.status = "同步失败，记录已保存在此设备";
        throw e;
      })
      .finally(() => (this.inflight = null));
    return this.inflight;
  }
  async exchange(pull) {
    // Each read and write binds the intended account ID to the authenticated session.
    while (this.pending.size) {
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
    if (!pull) return;
    let after = "";
    for (;;) {
      let rows = await api(
        "/api/learning?user=" +
          encodeURIComponent(this.user.id) +
          "&after=" +
          encodeURIComponent(after),
      );
      for (const r of rows)
        if (!this.rows.has(r.key) || this.rows.get(r.key).stamp < r.stamp) {
          this.persist(r);
          this.pending.delete(r.key);
        }
      if (rows.length < 100) break;
      after = rows.at(-1).key;
    }
  }
}
