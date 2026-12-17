import data from './linyuchen.json'

// 把「【標題】\n內容」格式的原始名片拆成段落，與 Gradio / PHP 版使用同一份資料。
export function parseCard(raw) {
  return raw
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block, index) => {
      const match = block.match(/^【([^】]+)】\s*\n?([\s\S]*)$/)
      return {
        id: index,
        title: match ? match[1] : `段落 ${index + 1}`,
        body: (match ? match[2] : block).trim(),
      }
    })
}

export const card = {
  name: '林宇辰',
  school: '台北市立建華高中 三年級 數理組',
  goal: '目標：資訊工程學系',
  tags: ['Python', 'PHP', 'JavaScript', 'Arduino', '本地端 AI', 'APCS 4/4', '多益 815'],
  sections: parseCard(data.raw),
}

export const sampleQuestions = [
  '請介紹你自己。',
  '你在智慧溫室專題裡負責什麼？',
  '後來怎麼解決感測值飄移？',
  '你未來有什麼規劃？',
]
