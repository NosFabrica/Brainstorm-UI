/** An XMLHttpRequest a test answers: uploads use one, as fetch can't say how far it is. */
import { vi } from "vitest";

export class FakeXhr {
  static all: FakeXhr[] = [];
  static begin(): void {
    FakeXhr.all = [];
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
  }
  method = "";
  url = "";
  sent: unknown;
  headers: Record<string, string> = {};
  status = 0;
  responseText = "";
  aborted = false;
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  private said: Record<string, string> = {};
  constructor() {
    FakeXhr.all.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getResponseHeader(name: string) {
    return this.said[name] ?? null;
  }
  send(body: unknown) {
    this.sent = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }
  answer(status: number, said: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.responseText = typeof said === "string" ? said : JSON.stringify(said);
    this.said = headers;
    this.onload?.();
  }
  fail() {
    this.onerror?.();
  }
}
