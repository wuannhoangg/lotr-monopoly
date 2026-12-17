// Test cờ "đã xem hướng dẫn nhanh" với localStorage giả. Chạy: npx tsx scripts/quickstart-test.ts
import { markQuickStartSeen, shouldAutoShowQuickStart } from "../src/ui/quickStartSeen";

let fails = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) fails++;
}

const g = globalThis as unknown as { localStorage?: unknown };

const mem = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (mem.has(k) ? (mem.get(k) as string) : null),
  setItem: (k: string, v: string) => void mem.set(k, v),
};
check("lần đầu: hiện", shouldAutoShowQuickStart() === true);
markQuickStartSeen();
check("sau khi đánh dấu: không hiện", shouldAutoShowQuickStart() === false);
check("khoá đúng tên", mem.get("tdtp.quickstart.seen.v1") === "1");

g.localStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};
check("localStorage ném lỗi: không hiện, không throw", shouldAutoShowQuickStart() === false);
let threw = false;
try {
  markQuickStartSeen();
} catch {
  threw = true;
}
check("markQuickStartSeen không throw khi bị chặn", !threw);

delete g.localStorage;
check("không có localStorage: không hiện", shouldAutoShowQuickStart() === false);

if (fails) {
  console.log(`\n${fails} test hỏng`);
  process.exit(1);
}
console.log("\nquickstart-test: tất cả pass");
