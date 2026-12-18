import data from './linyuchen.json'

// 把「【標題】\n內容」格式的原始名片拆成段落（只有離線範例使用）。
function parseSections(raw) {
  return raw
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block, index) => {
      const match = block.match(/^【([^】]+)】\s*\n?([\s\S]*)$/)
      return {
        title: match ? match[1] : `段落 ${index + 1}`,
        body: (match ? match[2] : block).trim(),
      }
    })
}

// 把後端的名片內容整理成畫面要用的樣子：補上展品編號和範例問題。
// sections 就是展品。學生有自己填範例問題時就用學生的，沒填時用展品標題產生。
export function prepareCard(content) {
  const sections = content.sections.filter((s) => s.body.trim()).map((s, id) => ({ ...s, id }))
  const questions = content.questions?.length
    ? content.questions.map((q) => q.question)
    : ['請介紹你自己。', ...sections.slice(0, 3).map((s) => `可以多說說「${s.title}」嗎？`)]
  // Set 會去掉重複的問題（例如兩件展品的標題相同）
  return { ...content, sections, sampleQuestions: [...new Set(questions)] }
}

// 離線範例：沒有後端時也能展示（/demo）。
export const demoCard = {
  ...prepareCard({
    name: '林宇辰',
    school: '台北市立建華高中 三年級 數理組',
    goal: '目標：資訊工程學系',
    tags: ['Python', 'PHP', 'JavaScript', 'Arduino', '本地端 AI', 'APCS 4/4', '多益 815'],
    sections: parseSections(data.raw),
  }),
  isDemo: true,
  sampleQuestions: [
    '請介紹你自己。',
    '你在智慧溫室專題裡負責什麼？',
    '後來怎麼解決感測值飄移？',
    '你未來有什麼規劃？',
  ],
}
