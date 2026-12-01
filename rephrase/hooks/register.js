// 最後の応答を、表示する前に別のモデルで推敲して読みやすくする mod。言語を問わず動き、
// 日本語の応答には日本語向けの指示と語の一覧を足す。

// 日本語で使わない語と、言い換えの候補。日本語向けの指示に渡し、効果の記録で前後の数を数える
const RULES = [
  { re: /(?<![有無])効(?:く|き|い|か|け|こう)/g, word: '効く', alt: '肝心・決め手・役立つ・合う（文脈で選ぶ）' },
  { re: /一択/g, word: '一択', alt: '有力なのはこれひとつ' },
  { re: /即詰み|詰みます|詰む/g, word: '詰む', alt: '立ち行かなくなる・破綻する' },
  { re: /地味に/g, word: '地味に', alt: '目立たないが' },
  { re: /ぶっちゃけ/g, word: 'ぶっちゃけ', alt: '率直に言うと' },
  { re: /存じ(?:ます|ません|ており)/g, word: '存じます', alt: '〜だと思います・知っています' },
  { re: /いたします|致します/g, word: 'いたします', alt: '〜します' },
  { re: /お申し付け/g, word: 'お申し付けください', alt: 'どちらにしますか・言ってください' },
  { re: /せていただ/g, word: '〜させていただく', alt: '〜します' },
  { re: /ございます/g, word: 'ございます', alt: 'あります・です' },
]

export function findPhrases(text) {
  if (!text) return []
  // コードの部分は数えない
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  const found = []
  for (const r of RULES) {
    const m = prose.match(r.re)
    if (m) found.push({ word: r.word, alt: r.alt, count: m.length, sample: m[0] })
  }
  return found
}


// 書き終えた返答を、別のモデルに言い換えさせてから表示する（2026-11-28）。
// 試した結果：一覧なしの言い換えでも硬い語はほぼ直るが「版」は残る。Sonnet は意味を変えることがあったので Opus を使う。
const REWRITE_MODEL = 'opus'
const REWRITE_MIN_CHARS = 1

// どの言語にも渡す共通の指示。応答の言語に関係なく読めるよう英語で書く
const REWRITE_HEAD =
  'Polish the wording of the reply below. Output only the polished reply, with no preface or explanation.\n' +
  'Keep its language, tone, register and dialect exactly as they are; change only the choice of words. ' +
  'Replace vague, overly casual or metaphorical expressions and stock phrases with concrete wording that says what actually happens. ' +
  'Do not just swap in synonyms: grasp what each sentence is trying to say and state it plainly. ' +
  'Do not change meaning, numbers or proper nouns. Keep quotations that discuss a word itself as they are.\n' +
  'Keep the Markdown structure (headings, lists, bold, tables). Never alter placeholders such as ⟦0⟧.\n'

// 日本語の応答にだけ足す指示
const REWRITE_JA =
  '【日本語の場合】話し言葉の動詞や名詞を書き言葉の語にする（例：足す→追加する、直す→修正する、消す→削除する、確かめる→確認する、とこ→ところ。「足しておきました」→「追加しておきました」）。' +
  'ただし業界の硬い漢語（当該・粒度・導線・刷新・担保・寄与・事象など）は使わず、ふだんの書き言葉にする。' +
  '次の語も使わない：' + RULES.map(r => `${r.word}→${r.alt}`).join('／') + '。' +
  '「拾う」「潰す」のような比喩の語は、何が起きるかが分かる語にする。' +
  '例：「体感速度に効いていた」→「画面が出るまで遅く感じていた」。\n'

// 仮名が一定数あれば日本語の応答とみなす
export function isJapanese(text) {
  const kana = text.match(/[\u3040-\u30ff]/g)
  return (kana ? kana.length : 0) >= 20
}

// ユーザーごとの語の一覧。2つの設定フォルダ（アカウント）で共有できるよう、~/.config に置く。
// 1行に「- 語 → 言い換え」。# で始まる行と空行は読まない
const WORDS_FILE = '.config/rephrase/words.md'

export function parseWords(text) {
  const words = []
  for (const line of (text ?? '').split('\n')) {
    const m = line.match(/^\s*[-*]\s*(.+?)\s*(?:→|->)\s*(.+?)\s*$/)
    if (m) words.push({ word: m[1], alt: m[2] })
  }
  return words
}

const WORDS_HEADER = '# ユーザーグロッサリー\n\nrephrase が推敲のたびに読み込むグロッサリーです。標準のグロッサリーに加えて、ここに挙げた言葉も言い換えます。1行に1語ずつ、箇条書きで「言葉 → 言い換え」の形で書きます。\n\n'

async function wordsPath($) {
  return `${await $.env.get('HOME')}/${WORDS_FILE}`
}

// 標準の一覧（mod に同梱）と自分用の一覧を合わせて読む
async function readWords($) {
  const read = async path => { try { return parseWords(await $.fs.read(path)) } catch { return [] } }
  return [...await read(`${$.plugin.root}/words.default.md`), ...await read(await wordsPath($))]
}

export function rewritePrompt(masked, words = []) {
  const own = words.length
    ? 'Also avoid these words (word → preferred wording): ' +
      words.map(w => `${w.word} → ${w.alt}`).join(' / ') + '\n'
    : ''
  return REWRITE_HEAD + (isJapanese(masked) ? REWRITE_JA : '') + own + '\n' + masked
}

// コード・パス・URL と、<!-- raw --> 〜 <!-- /raw -->（旧 polish-off 〜 polish-on）で囲んだ部分は言い換えさせない
export function maskText(text) {
  const keep = []
  const masked = text.replace(/<!-- raw -->[\s\S]*?<!-- \/raw -->|<!-- polish-off -->[\s\S]*?<!-- polish-on -->|```[\s\S]*?```|`[^`\n]*`|https?:\/\/[\x21-\x7e]+|(?:~|\/Users|\/private)\/[\w.\-\/~@%+]+/g, m => {
    keep.push(m)
    return `⟦${keep.length - 1}⟧`
  })
  return { masked, keep }
}

export function unmaskText(text, keep) {
  for (let i = 0; i < keep.length; i++) {
    if (text.split(`⟦${i}⟧`).length !== 2) return null // 印が消えた・増えたら使わない
  }
  return text.replace(/⟦(\d+)⟧/g, (m, i) => keep[Number(i)] ?? m)
}

// 本文が十分あるときだけ推敲する。日本語は文字数、ほかの言語は空白を除いた文字数で見る
const REWRITE_MIN_CHARS_OTHER = 1
export function shouldRewrite(text) {
  if (!text) return false
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  if (isJapanese(prose)) {
    const ja = prose.match(/[\u3040-\u30ff\u4e00-\u9fff]/g)
    return (ja ? ja.length : 0) >= REWRITE_MIN_CHARS
  }
  return prose.replace(/\s/g, '').length >= REWRITE_MIN_CHARS_OTHER
}

let lastOriginal = null

// 費用の記録：本体（全エージェント）と言い換えのトークンを $.store に足していく。
// 重みは Anthropic の料金の比（入力1・キャッシュ読み0.1・キャッシュ書き1.25・出力5）
const W = { in: 1, cr: 0.1, cw: 1.25, out: 5 }
function weigh(u) { return u.in * W.in + u.cr * W.cr + u.cw * W.cw + u.out * W.out }
function blank() { return { in: 0, out: 0, cr: 0, cw: 0, n: 0 } }
async function record($, which, usage) {
  if (!usage) return
  try {
    const c = (await $.store.get('cost')) ?? { since: new Date().toISOString(), main: blank(), rw: blank() }
    const t = c[which]
    t.in += usage.input_tokens ?? 0
    t.out += usage.output_tokens ?? 0
    t.cr += usage.cache_read_input_tokens ?? 0
    t.cw += usage.cache_creation_input_tokens ?? 0
    t.n += 1
    await $.store.set('cost', c)
  } catch {}
}
export function costReport(c) {
  if (!c) return 'まだ記録がありません。'
  const m = weigh(c.main), r = weigh(c.rw)
  const pct = m ? (r / m * 100).toFixed(1) : '—'
  const k = n => (n / 1000).toFixed(1) + 'k'
  return [
    `記録の開始：${c.since}`,
    `本体：${c.main.n} 回のリクエスト（入力 ${k(c.main.in)}・キャッシュ読み ${k(c.main.cr)}・キャッシュ書き ${k(c.main.cw)}・出力 ${k(c.main.out)}）`,
    `言い換え：${c.rw.n} 回（入力 ${k(c.rw.in)}・出力 ${k(c.rw.out)}）`,
    `費用の増え（料金の比で重み付け）：約 ${pct}%`,
  ].join('\n')
}

// 効果の記録（2026-12-01）：言い換えの対象になった返答の数、差し替えたか元のまま出したか（理由ごと）、
// 口ぐせの語の前後の数、変わった字数の割合、直近の前後の文を $.store の 'effect' に残す
const SAMPLE_LIMIT = 30

// 2行だけ持つ編集距離。長い文は計算が重くなるので、両方とも 6000 字までで切る
export function editDistance(a, b) {
  a = a.slice(0, 6000); b = b.slice(0, 6000)
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  let cur = new Array(b.length + 1)
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    const ca = a.charCodeAt(i - 1)
    for (let j = 1; j <= b.length; j++) {
      cur[j] = ca === b.charCodeAt(j - 1) ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1])
    }
    ;[prev, cur] = [cur, prev]
  }
  return prev[b.length]
}

function blankEffect() {
  return {
    since: new Date().toISOString(),
    short: 0, // 日本語の地の文が足りず、言い換えなかった
    split: 0, // 文が複数に分かれていて、言い換えなかった
    tried: 0, // 言い換えを頼んだ
    applied: 0, // 差し替えた
    fail: { noAnswer: 0, mask: 0, tooShort: 0, error: 0 },
    words: {}, // 語ごとの { before, after }
    chars: { before: 0, edits: 0 }, // 差し替えた文の元の字数と、編集距離の合計
    samples: [],
  }
}

async function recordEffect($, update) {
  try {
    const s = (await $.store.get('effect')) ?? blankEffect()
    update(s)
    await $.store.set('effect', s)
  } catch {}
}

export function effectReport(s) {
  if (!s) return '効果の記録はまだありません。'
  const pct = (a, b) => (b ? (a / b * 100).toFixed(1) + '%' : '—')
  const f = s.fail
  const failed = f.noAnswer + f.mask + f.tooShort + f.error
  const words = Object.entries(s.words)
    .filter(([, v]) => v.before || v.after)
    .sort((a, b) => b[1].before - a[1].before)
    .map(([w, v]) => `  ${w}：${v.before} → ${v.after}`)
  const totalBefore = Object.values(s.words).reduce((n, v) => n + v.before, 0)
  const totalAfter = Object.values(s.words).reduce((n, v) => n + v.after, 0)
  return [
    `効果の記録の開始：${s.since}`,
    `言い換えなかった：地の文が短い ${s.short} 回・文が分かれている ${s.split} 回`,
    `言い換えを頼んだ：${s.tried} 回 → 差し替えた ${s.applied} 回（${pct(s.applied, s.tried)}）・元のまま ${failed} 回` +
      `（答えなし ${f.noAnswer}・印の崩れ ${f.mask}・短すぎ ${f.tooShort}・エラー ${f.error}）`,
    `変わった字数：差し替えた文の約 ${pct(s.chars.edits, s.chars.before)}（編集距離 ÷ 元の字数）`,
    `口ぐせの語（差し替えた文の前 → 後）：合計 ${totalBefore} → ${totalAfter}`,
    ...words,
    `前後の文は /rephrase-samples で見られる（直近 ${s.samples.length} 件）`,
  ].join('\n')
}

// 共通の語は正規表現で、個人の語は表記どおりに数える。「死ぬ・生きている」「拾う（値を）」は、括弧を外して ・ で分けた表記ごとに数える
function countWords(text, words = []) {
  const m = {}
  for (const f of findPhrases(text)) m[f.word] = f.count
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  for (const w of words) {
    const forms = w.word.replace(/[（(].*?[）)]/g, '').split('・').map(x => x.replace(/^〜/, '').trim()).filter(Boolean)
    const n = forms.reduce((sum, f) => sum + prose.split(f).length - 1, 0)
    if (n) m[w.word] = n
  }
  return m
}

async function rewrite($, text, words) {
  const { masked, keep } = maskText(text)
  const r = await $.model.complete({ model: REWRITE_MODEL, prompt: rewritePrompt(masked, words), maxTokens: 8000 })
  if (r.isAnswered) await record($, 'rw', r.usage)
  if (!r.isAnswered || !r.text) return { reason: 'noAnswer' }
  const out = unmaskText(r.text.trim(), keep)
  if (!out) return { reason: 'mask' }
  if (out.length < text.length * 0.5) return { reason: 'tooShort' }
  return { out }
}

async function rewriteAndRecord($, text) {
  const words = await readWords($)
  let res
  try { res = await rewrite($, text, words) } catch { res = { reason: 'error' } }
  await recordEffect($, s => {
    s.tried += 1
    if (!res.out) { s.fail[res.reason] += 1; return }
    s.applied += 1
    const before = countWords(text, words), after = countWords(res.out, words)
    for (const w of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const v = s.words[w] ?? (s.words[w] = { before: 0, after: 0 })
      v.before += before[w] ?? 0
      v.after += after[w] ?? 0
    }
    const edits = editDistance(text, res.out)
    s.chars.before += Math.min(text.length, 6000)
    s.chars.edits += edits
    s.samples.push({ at: new Date().toISOString(), edits, before: text, after: res.out })
    if (s.samples.length > SAMPLE_LIMIT) s.samples.splice(0, s.samples.length - SAMPLE_LIMIT)
  })
  return res.out ?? null
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'rephrase-before', description: '直前の返答の、言い換える前の文を見る' })
    await $.command.register({ name: 'rephrase-cost', description: '言い換えの効果と、増えた費用の割合を見る（reset で記録を消す）' })
    await $.command.register({ name: 'rephrase-words', description: '標準とユーザーのグロッサリーの中身と、ファイルの場所を見る' })
    await $.command.register({ name: 'rephrase-add', description: 'ユーザーグロッサリーに言葉を追加する（例：/rephrase-add 版 → バージョン）' })
    await $.command.register({ name: 'rephrase-samples', description: '言い換えた前後の文を見る（数を渡すと直近から何件か。既定は3件）' })
    return next(e)
  }).catch(async ($, e, next) => next(e))

  on('command.run', { command: 'rephrase-samples' }, async ($, e) => {
    const s = await $.store.get('effect')
    const n = Math.max(1, Number(e.args.trim()) || 3)
    const list = (s?.samples ?? []).slice(-n).reverse()
    if (!list.length) return { text: '言い換えた文はまだありません。' }
    return {
      text: list.map(x => `── ${x.at}（編集距離 ${x.edits}）\n【前】\n${x.before}\n\n【後】\n${x.after}`).join('\n\n'),
    }
  })

  // ファイルに書く文章も推敲する。対象は Markdown とテキストのファイルだけ（コードは触らない）
  const isProse = path => /\.(md|markdown|txt)$/i.test(path ?? '')
  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    if (!isProse(e.file_path) || !shouldRewrite(e.content)) return next(e)
    const out = await rewriteAndRecord($, e.content)
    return next(out ? { ...e, content: out } : e)
  }).catch(async ($, e, next) => next(e))

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    if (!isProse(e.file_path) || !shouldRewrite(e.new_string)) return next(e)
    const out = await rewriteAndRecord($, e.new_string)
    return next(out ? { ...e, new_string: out } : e)
  }).catch(async ($, e, next) => next(e))

  on('command.run', { command: 'rephrase-words' }, async ($) => {
    const path = await wordsPath($)
    const words = await readWords($)
    const list = words.length ? words.map(w => `- ${w.word} → ${w.alt}`).join('\n') : '（まだありません。/rephrase-add 語 → 言い換え で追加できます）'
    return { text: `グロッサリー（標準 ${$.plugin.root}/words.default.md ＋ ユーザーグロッサリー ${path}）\n\n${list}` }
  })

  on('command.run', { command: 'rephrase-add' }, async ($, e) => {
    const [entry] = parseWords('- ' + e.args.trim())
    if (!entry) return { text: '「/rephrase-add 語 → 言い換え」の形で入力してください。' }
    const path = await wordsPath($)
    let text = ''
    try { text = await $.fs.read(path) } catch { text = WORDS_HEADER }
    await $.fs.write(path, text.replace(/\n*$/, '\n') + `- ${entry.word} → ${entry.alt}\n`)
    return { text: `追加しました：${entry.word} → ${entry.alt}` }
  })

  on('command.run', { command: 'rephrase-before' }, async () => ({
    text: lastOriginal ? '言い換える前の文：\n\n' + lastOriginal : '言い換えた返答はまだありません。',
  }))

  on('command.run', { command: 'rephrase-cost' }, async ($, e) => {
    if (e.args.trim() === 'reset') {
      await $.store.delete('cost')
      await $.store.delete('effect')
      return { text: '費用と効果の記録を消しました。' }
    }
    return { text: effectReport(await $.store.get('effect')) + '\n\n' + costReport(await $.store.get('cost')) }
  })

  // メインの返答だけ。ツールを呼ばずに終わる返答（最後の報告）を、出す前に言い換える
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      const res = yield* next(e)
      await record($, 'main', res?.usage)
      return res
    }
    const it = next(e)[Symbol.asyncIterator]()
    const held = []
    let passThrough = false
    let r
    while (!(r = await it.next()).done) {
      const c = r.value
      if (passThrough) { yield c; continue }
      if (c.kind === 'tool') {
        passThrough = true
        for (const h of held) yield h
        held.length = 0
        yield c
        continue
      }
      held.push(c)
    }
    const result = r.value
    await record($, 'main', result?.usage)
    if (passThrough) return result

    const texts = held.filter(c => c.kind === 'text')
    const original = texts.map(c => c.text).join('')
    let rewritten = null
    if (!shouldRewrite(original)) {
      if (original.trim()) await recordEffect($, s => { s.short += 1 })
    } else if (new Set(texts.map(c => c.index)).size !== 1) {
      await recordEffect($, s => { s.split += 1 })
    } else {
      rewritten = await rewriteAndRecord($, original)
    }
    if (!rewritten) {
      for (const h of held) yield h
      return result
    }
    lastOriginal = original
    let placed = false
    for (const h of held) {
      if (h.kind !== 'text') { yield h; continue }
      if (!placed) { yield { ...h, text: rewritten }; placed = true }
    }
    return result && typeof result === 'object' ? { ...result, answer: rewritten } : result
  }).catch(async function* ($, e, next) { return yield* next(e) })
}
