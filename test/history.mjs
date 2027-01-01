// Which earlier versions are dropped: none from the last week, all but each day's last before that, and the oldest when room runs out.
import { toDrop } from '../src/history.js'
const HOUR = 36e5
const now = new Date(2027, 0, 20, 12).getTime()
const at = (days, hours, doc = 'a', size = 1000) => ({ id: now - days * 24 * HOUR - hours * HOUR, doc, size })
const ids = (l) => l.map((v) => v.id).sort()
const cases = [
  ['最近一周全留', [at(0, 1), at(0, 2), at(6, 1), at(6, 2)], []],
  ['更早的每天留最后一份，各篇分开算', [at(10, 1), at(10, 2), at(10, 3), at(10, 2, 'b'), at(11, 1)], [at(10, 2), at(10, 3)]],
  ['放不下时先删最旧的', [at(0, 1, 'a', 50e6), at(0, 2, 'a', 20e6), at(0, 3, 'a', 20e6)], [at(0, 3)]],
  ['再大也留最新一份', [at(0, 1, 'a', 500e6)], []],
]
export async function run() {
  let failed = 0
  for (const [name, list, want] of cases)
    if (String(ids(toDrop(list, now))) !== String(ids(want))) failed++, console.log(`✗ ${name}`)
  console.log(`历史清理：${cases.length - failed}/${cases.length} 通过`)
  return failed
}
if (import.meta.url === `file://${process.argv[1]}`) process.exit((await run()) ? 1 : 0)
