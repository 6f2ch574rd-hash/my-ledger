/* 我的記帳本 — 離線快取＋推播通知（v22：新文案庫、填入帳本資料、不重複抽句） */
const CACHE = 'my-ledger-v22';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-dark-180.png',
  './icons/icon-gray-180.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  // 'ledger-nag' 存的是推播要用的狀態，不能被清掉
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'ledger-nag').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 收到頁面「立即更新」指令時，讓新 SW 立刻接管
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== location.origin) return;   // 推播伺服器等外部請求直接走網路
  // App 殼：網路優先（離線才用快取）→ 每次開啟都拿到最新版
  if (req.mode === 'navigate' || req.url.endsWith('.html') || req.url.endsWith('/')) {
    e.respondWith(
      caches.open(CACHE).then(async cache => {
        const cached = await cache.match('./index.html');
        return fetch(req)
          .then(res => {
            const path = new URL(req.url).pathname;
            const isMain = path.endsWith('/') || path.endsWith('/index.html');
            if (res && res.status === 200 && isMain) cache.put('./index.html', res.clone());
            return res;
          })
          .catch(() => cached);
      })
    );
    return;
  }
  // 其他同源靜態檔：快取優先，退回網路
  e.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res && res.status === 200 && new URL(req.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => cached))
  );
});

/* ---------------- 推播通知 ----------------
   伺服器送來的是空推播；收到後向伺服器問「這次為什麼推」（/why），再依煩人程度和幾天沒記帳決定文字。
   問不到的時候，就照手機上存的狀態發一則記帳提醒。iPhone 規定每一則推播都要顯示通知。 */
/* 文案庫：三種人設（溫和＝照顧你的朋友、囉嗦＝愛唸的室友、地獄＝來討債的帳本），依幾天沒記分等級。
   每則＝隨機標題＋隨機內文，再填入自己的帳本資料。同一等級的句子會先輪完一遍才重來（記在 ledger-nag 快取裡，換天也有效），
   用到缺少資料的句子會自動跳過。s0 今天還沒記、s1 昨天沒記、s2 兩天以上、s3 四天以上（只有地獄）。f＝當天第一則。 */
const NAG_LIB = {"gentle":{"s0":{"t":["今天花了什麼？記一下吧","記帳時間到囉 ☕","今天的帳還空空的喔","趁還記得，順手記一下","10 秒就好，記完就沒事了","今天辛苦了，記完帳就去休息吧","今天的錢花去哪了？","幫月底的自己記一筆","有空再記就好，不急","今天有喝手搖嗎？也要記喔","發票還在口袋的話，現在記最快","記一筆，今天就圓滿了"],"b":["這個月目前花了 {month}，記完今天的就完整了。","上一筆是{lastName} {lastAmt}，那今天呢？","你最近一天大概花 {avg}，看看今天有沒有比較省。","這個月花最多的是「{top}」，今天也是嗎？","不用很準，大概的金額也可以。","點一下就能記，不用想太久。","現在 {time}，趁還記得最準。","今天記好，月底對帳就不會頭痛。"]},"s1":{"t":["昨天沒記到，沒關係啦","昨天跟今天一起記，現在還想得起來","昨天很忙齁？今天補上就好","順便把昨天的也記一下吧","補一下昨天的，不用急","昨天的發票還在嗎？","漏一天而已，補起來就好"],"b":["上次記帳是 {last}，記的是{lastName}。","翻一下錢包或發票，昨天花了什麼很快就想起來。","你平常一天大概花 {avg}，昨天應該也有花一點。","隔一天還記得住，再久就容易漏掉小錢了。","先記大筆的，小的想到再補就好。"]},"s2":{"t":["好久不見，{d} 天了","有點想你，回來記一筆吧","{d} 天沒記也沒關係，今天開始就好","帳本一直在等你喔","不用全部補，從今天開始也很好","歡迎回來，隨時都可以重新開始","最近很忙吧？記一筆就好","想到的時候記一筆就好"],"b":["上次記帳是 {last}。隔太久小錢很容易忘，先記今天的就好。","你平常一天花 {avg}，這幾天大概有 {est} 還沒記，想到多少記多少。","可以先記大筆的，零錢之後再說。","最後一筆是 {last} 的{lastName}，之後的慢慢補就好。","隔太久金額容易記錯，對一下網銀或行動支付的紀錄會比較準。"]}},"nag":{"s0":{"t":["第 {n} 次了，你不累我都累了","我又來了（第 {n} 次）","第 {n} 次，錢不會自己跟你報帳","第 {n} 次，你是不是把我關靜音了？","我有在數喔，這是第 {n} 次","第 {n} 次，記一筆我就走，真的","還沒記喔？那我就坐在這邊等","已讀不回第 {n} 次","第 {n} 次，我唸到自己都會背了","欸，第 {n} 次了喔","第 {n} 次，我很有耐心，但耐心快用完了","我知道你在忙，所以小聲說：記帳","第 {n} 次，唉～","講第 {n} 次了，你有沒有在聽啊","你再不記，我就要唸到晚上了"],"b":["上一筆是{lastName} {lastAmt}，之後就沒下文了。","這個月已經花 {month} 了，今天的還沒算進去喔。","你這個月最常花在「{top}」，今天該不會又是吧。","記一筆才 10 秒，我唸你要唸一整天欸。","你記完我就安靜，說好的喔。","現在都 {time} 了，再晚就想不起來了啦。","你平常一天花 {avg}，今天的咧？","記完今天的，我今天就不來了，保證。"],"f":["記帳時間到囉，我等一下還會再來喔","今天的帳咧？我會一直來問喔","我來了，你知道我不會只來一次吧","今天第一次提醒，不會是最後一次"]},"s1":{"t":["昨天沒記，今天也還沒，是要我一直問喔？","今天再不記，明天就要補三天了","昨天漏記，我都有看到喔","一天沒記還好，兩天就會開始忘喔","昨天放你一馬，今天我會比較吵","昨天的帳還沒記喔","提醒一下：昨天加今天，兩天份","我昨天很乖沒吵你，今天就不一定了"],"b":["上次記帳是 {last}（{lastName}），已經是前天的事了。","你平常一天大概花 {avg}，昨天那份還沒記。","先補昨天的，今天的晚點再記也行，但都要記喔。","隔一天還想得起來，現在補最快。","兩天份記完，我就恢復成平常那種煩。"]},"s2":{"t":["{d} 天了，我每天都準時來，你咧？","我等你 {d} 天了，記一筆就好嘛","你說好要記帳的，{d} 天前說的","{d} 天了，你是不是偷偷去用別的記帳 App？","這 {d} 天你的錢到底花去哪了？","{d} 天沒消息，我都想去報警了","第 {d} 天，我還在喔","是不是我太囉嗦，你才不理我？","{d} 天欸！你知道 {d} 天可以花掉多少錢嗎？","我在冰箱上貼了紙條：記帳","{d} 天沒記，我嘆氣嘆到快沒氣了","你再不回來，我就要打給你媽了（開玩笑的）"],"b":["上次是 {last} 記的{lastName}。拖越久，午餐、零錢、轉帳越容易漏記或記錯。","你平常一天花 {avg}，這 {d} 天大概有 {est} 沒記到。","記得的先記就好，我不會一筆一筆跟你對啦……應該。","看一下網銀或行動支付的紀錄，補起來比較快，也比較不會記錯。","這個月帳上才 {month}，我不太相信只有這樣。","記一筆，我就不唸了。"]}},"hell":{"s0":{"t":["第 {n} 次，我數到三喔","第 {n} 次，你很敢喔","第 {n} 次了，我還有很多次","第 {n} 次，我超有耐心的","叮咚～第 {n} 次催帳","你可以滑掉我，但花掉的錢滑不掉","記帳。（第 {n} 遍）","第 {n} 次，我不會累，我是程式","你滑掉我的速度這麼快，記帳應該也很快吧","第 {n} 次，今天帳本還是空的","人咧？","記帳啦記帳啦記帳啦","第 {n} 次，你今天是打算跟我耗喔？"],"b":["上一筆是{lastName} {lastAmt}，之後就沒了。","這個月都花 {month} 了，今天的帳還是空的。","記一筆我馬上消失，不記我們就慢慢耗。","現在 {time}，趁我還沒變兇快記一記。","你平常一天花 {avg}，今天的我會一直問到有為止。","打開、按 +、打數字，三步就能讓我閉嘴。"],"f":["地獄模式開始，今天不記帳我就一直來","你好，今天由我負責催你記帳","今天的帳記了沒？沒有的話，我們有得聊了"]},"s1":{"t":["昨天放你一馬，今天不會了","昨天的帳還欠著喔","昨天沒記？我都有看到喔","一天沒記叫不小心，兩天叫習慣","我昨天忍住了，今天不忍了","昨天沒記，今天還不記，你很敢喔","兩天沒記，你是在哈囉？","昨天的錢：「你都不記我」"],"b":["上次記帳是 {last}，昨天那份大概 {avg} 還沒記。","昨天加今天，現在補只要一分鐘，明天就要三分鐘。","再拖一天，我就開始一則一則疊在你鎖定畫面上。","昨天的午餐、飲料、車錢，現在還想得起來，明天就難說了。"]},"s2":{"t":["你很敢喔，{d} 天不記帳","人咧？","我真的會謝，{d} 天了欸","錢花了不記，是在哈囉？","好喔，那我就一直傳","你滑掉我也沒用，我等一下又來","今天第 {n} 則了，我還有很多","欸欸欸欸欸","記帳啦記帳啦記帳啦","你再不記，我就繼續傳到你記","{d} 天沒記，月底吃土不要怪我","我不會停，除非你記一筆","你以為上一則是最後一則？","又是我，意外嗎？","嗨，我又來了","{d} 天沒記帳，你的錢是被偷了喔？","錢不會自己長腳跑掉，是你花掉的","{d} 天沒記，大概 {est} 不見了","{est} 去哪了？你說啊","你是不是以為不記就等於沒花？","沒記不代表沒花喔","錢花得很爽，帳都沒在記","滑掉這則很快，記一筆也很快","你看通知的時間都夠記好幾筆了","我可以這樣傳一整天","我不是在開玩笑，我真的會一直傳","我傳到手好痠（雖然我沒有手）","你不記帳，我就不睡覺","帳本：我好空虛","帳本已經 {d} 天沒吃到東西了","記一筆，我馬上消失，真的","好啦，我再傳一則就好（騙你的）","已讀不回第 {n} 次","你是不是把我封鎖了？還沒喔？那就記帳","第 {n} 則了，你手機都快被我傳沒電了","再不記，月底你會在超商看著餘額發呆","你在等什麼？等我傳第 {n} 則嗎？","我已經數不清這是第幾則了，你應該也是","你記帳我就走，你不記我就住下來","打開 App 只要一秒，你已經看我好幾秒了","不記帳的人，通知比較多喔"],"b":["上次記帳是 {last}（{lastName} {lastAmt}），之後 {d} 天都是空的。","你平常一天花 {avg}，這 {d} 天大概有 {est} 沒記到。","拖越久越會忘，{d} 天前的午餐、飲料、轉帳，等等就想不起來了。","這個月才記了 {month}，真的只花這樣？我不信。","你這個月最常花在「{top}」，這幾天應該也有吧。","記一筆，通知馬上停。","不用全部補，記一筆今天的就好，我就停。","打開網銀或行動支付紀錄對一下，五分鐘就補完。","現在 {time}，你每拖一小時，我就多傳二十則。","記完就安靜了，我保證。","後面還有喔，想讓我閉嘴只有一招：記帳。","再拖下去，金額真的會記錯，到時候帳都對不起來。"]},"s3":{"t":["{d} 天了，你還好嗎？你的帳本不太好","{d} 天沒記帳，你是去當兵了嗎？","{d} 天，我差點以為你把 App 刪了","你上次記帳是 {last}，我都快忘記你長怎樣了","{d} 天沒記，我決定每個小時都來","{d} 天沒記，估計 {est} 不知道去哪了","{est}！這是我猜的，不對的話來改啊","地獄模式第 {d} 天，我精神很好，你呢？","你可以不愛我，但你要記帳","我沒有生氣，只是很失望","你上次理我是 {last}，那時候我們多好","我們重新開始好不好？記一筆就好","往下滑看看，我已經疊一大串了","{d} 天了，我傳的通知都比你記的帳還多","你不來找我，我只好一直來找你","你已經欠帳本 {d} 天了","我是第 {n} 則，後面還在排隊喔","最後通牒！（這週第 {n} 次的那種）","{d} 天不記帳，你是有什麼秘密嗎？","錢包：我好空。帳本：我也好空。","再不記，我就要開始寫你的花費猜測了","你的帳本現在乾淨到可以當白紙用","{d} 天沒記，你月底要怎麼對帳？我很好奇"],"b":["你平常一天花 {avg}，這 {d} 天大概有 {est} 沒記，越晚補越對不起來。","最後一筆是 {last} 的{lastName} {lastAmt}，之後錢去哪了只有你知道，而且你也快忘了。","先記大筆的，小錢我放你一馬；不記的話，我一則都不放過。","打開帳本、按 +、打個數字，三步換我閉嘴。","{d} 天前花了什麼現在很難想起來了，開網銀或行動支付的紀錄對著補，比較不會記錯。","這個月帳上才 {month}，實際一定更多，差的那些就是我一直傳的原因。","你最常花在「{top}」，從這一類開始補最快。","記一筆，今天的轟炸就結束，說真的。","我會一直傳，直到帳本出現今天的日期。","不想補也沒關係，記一筆今天的，我就當你回來了。"]}}};
const fmt = n => 'NT$' + Math.round(Math.abs(n)).toLocaleString('en-US');
const md = s => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
function localDate(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000); }
async function readKey(k) {
  try { const r = await caches.open('ledger-nag').then(c => c.match(k)); if (r) return await r.json(); } catch (e) {}
  return {};
}
const readState = () => readKey('./__nagstate');
async function saveBag(bag) {
  try { await caches.open('ledger-nag').then(c => c.put('./__nagbag', new Response(JSON.stringify(bag), { headers: { 'Content-Type': 'application/json' } }))); } catch (e) {}
}
async function fetchWhy(st) {
  if (!st.api || !st.id || !st.token) return null;
  try {
    const r = await fetch(st.api + '/why', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: st.id, token: st.token }) });
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j.msgs) ? j.msgs : null;
  } catch (e) { return null; }
}
const fillT = (s, V) => s.replace(/\{(\w+)\}/g, (x, k) => V[k] != null ? V[k] : x);
const usable = (s, V) => !/\{(\w+)\}/.test(s.replace(/\{(\w+)\}/g, (x, k) => V[k] != null && V[k] !== '' ? '' : x));
// 抽完一輪才重來；重新洗牌時避開上一句，避免剛好連著出現
function drawLine(bag, key, list, V) {
  const ok = list.map((_, i) => i).filter(i => usable(list[i], V));
  if (!ok.length) return null;
  let rem = (Array.isArray(bag[key]) ? bag[key] : []).filter(i => ok.includes(i));
  if (!rem.length) { rem = ok.slice(); if (rem.length > 1) rem = rem.filter(i => i !== bag[key + '_l']); }
  const i = rem[Math.floor(Math.random() * rem.length)];
  bag[key] = rem.filter(x => x !== i); bag[key + '_l'] = i;
  return list[i];
}
function nagVars(st, gap, missed, n, last) {
  const s = st.s || {}, now = new Date(), h = now.getHours();
  return {
    d: gap, n, last: md(last),
    lastName: s.ln || null, lastAmt: s.la ? fmt(s.la) : null,
    avg: s.avg ? fmt(s.avg) : null, est: s.avg && missed > 0 ? fmt(s.avg * missed) : null,
    month: s.mon ? fmt(s.mon) : null, top: s.top || null,
    time: `${h < 12 ? '上午' : '下午'} ${(h % 12) || 12}:${String(now.getMinutes()).padStart(2, '0')}`
  };
}
function nagNote(st, m, bag) {
  const level = NAG_LIB[(m && m.level) || st.level] ? ((m && m.level) || st.level) : 'nag';
  const today = localDate(new Date());
  let last = st.last || (m && m.logged) || today;
  if (m && m.logged && m.logged > last) last = m.logged;
  const gap = Math.max(0, daysBetween(last, today)), missed = Math.max(0, gap - 1), n = (m && m.n) || 1;
  const T = NAG_LIB[level];
  const sk = missed <= 0 ? 's0' : missed === 1 ? 's1' : (missed >= 4 && T.s3) ? 's3' : 's2', S = T[sk];
  const V = nagVars(st, gap, missed, n, last);
  const useFirst = sk === 's0' && n === 1 && S.f;
  const title = drawLine(bag, level + sk + (useFirst ? 'f' : 't'), useFirst ? S.f : S.t, V) || '記帳時間到囉';
  const body = drawLine(bag, level + sk + 'b', S.b, V) || '點一下打開記帳本。';
  // 囉嗦、地獄：兩天以上沒記，就不蓋掉舊的，一則一則疊在鎖定畫面
  const stack = level !== 'gentle' && missed >= 2;
  return { title: fillT(title, V), body: fillT(body, V), tag: stack ? 'ledger-nag-' + Date.now() + '-' + n : 'ledger-nag', badge: Math.max(1, gap) };
}
function cardNote(m) {
  const title = m.days === 0 ? `今天是「${m.n}」的繳款截止日` : `「${m.n}」${m.days} 天後要繳卡費`;
  const body = `${m.a ? `應繳 ${fmt(m.a)}，` : ''}${md(m.d)} 截止。繳完記得在記帳本記錄繳款。`;
  return { title, body, tag: 'ledger-card-' + m.n };
}
function budNote(m) {
  if (m.th >= 100) return { title: '這個月預算超支了', body: `已經超出 ${fmt(m.left)}。接下來每一筆都在花下個月的錢。`, tag: 'ledger-bud' };
  return { title: `這個月預算用了 ${m.p}%`, body: `還剩 ${fmt(m.left)}${m.day ? `，平均每天可用 ${fmt(m.day)}` : ''}。`, tag: 'ledger-bud' };
}
async function buildNotes(e) {
  const st = await readState();
  let data = {};
  try { data = e && e.data ? e.data.json() : {}; } catch (err) {}
  if (data && data.title) return [{ title: data.title, body: data.body || '', tag: 'ledger-nag' }];
  const msgs = await fetchWhy(st), out = [], bag = await readKey('./__nagbag');
  (msgs || []).forEach(m => {
    if (m.kind === 'nag') out.push(nagNote(st, m, bag));
    else if (m.kind === 'card') out.push(cardNote(m));
    else if (m.kind === 'bud') out.push(budNote(m));
    else if (m.kind === 'test') out.push({ title: '測試通知', body: '推播運作正常 ✅ 之後的提醒會從這裡跳出來。', tag: 'ledger-test' });
  });
  if (!out.length) out.push(nagNote(st, null, bag));
  await saveBag(bag);
  return out;
}
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const notes = await buildNotes(e);
    for (const t of notes) {
      await self.registration.showNotification(t.title, {
        body: t.body, tag: t.tag, renotify: true,
        icon: './icons/icon-192.png',
        data: { url: './index.html?from=push' }
      });
    }
    const nag = notes.find(t => t.badge);
    try { if (nag && self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(nag.badge); } catch (err) {}
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './index.html';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) { try { await c.focus(); return; } catch (err) {} } }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});
