import { useRef, useState } from 'react'
import { imageUrl, uploadExhibitImage, youtubeId, youtubeThumb } from '../api/media.js'

const MAX_EXHIBITS = 8
const MAX_QUESTIONS = 4

// 給每件展品一個編號，刪除或移動展品時 React 才不會弄混輸入框
let nextKey = 0
const newKey = () => (nextKey += 1)
const blankExhibit = () => ({ key: newKey(), title: '', body: '', image: null, video: '' })

export default function CardEditor({ content, onSave, onCancel }) {
  const [form, setForm] = useState({
    ...content,
    gender: content.gender ?? '', // 較早儲存的名片沒有這個欄位
    tags: content.tags.join('、'),
    sections: content.sections.map((s) => ({
      ...blankExhibit(), ...s, video: s.video ? `https://youtu.be/${s.video}` : '',
    })),
    // 固定顯示 4 格，沒填的格子儲存時會去掉
    questions: Array.from({ length: MAX_QUESTIONS }, (_, i) => content.questions?.[i] ?? { question: '', answer: '' }),
  })
  const [uploading, setUploading] = useState(0) // 正在上傳的圖片數量
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value })
  // 上傳圖片要等一下，這段時間學生可能改了別的欄位，所以要用最新的 form 來改
  const setExhibits = (change) => setForm((f) => ({ ...f, sections: change(f.sections) }))
  const setExhibit = (key, field, value) =>
    setExhibits((list) => list.map((s) => (s.key === key ? { ...s, [field]: value } : s)))
  const moveExhibit = (index, step) => setExhibits((list) => {
    const next = [...list]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    return next
  })

  const setQuestion = (index, field, value) =>
    setForm({ ...form, questions: form.questions.map((q, i) => (i === index ? { ...q, [field]: value } : q)) })

  async function submit(event) {
    event.preventDefault()
    const tags = form.tags.split(/[、,，\n]/).map((t) => t.trim()).filter(Boolean)
    if (tags.length > 12 || tags.some((t) => t.length > 30)) {
      setError('每個標籤最多 30 個字，上限為 12 個標籤！')
      return
    }
    const badVideo = form.sections.findIndex((s) => s.video.trim() && !youtubeId(s.video))
    if (badVideo >= 0) {
      setError(`展品 ${badVideo + 1} 的影片網址不是 YouTube 影片！`)
      return
    }
    const orphan = form.questions.findIndex((q) => q.answer.trim() && !q.question.trim())
    if (orphan >= 0) {
      setError(`範例問題 ${orphan + 1} 尚未填寫問題！`)
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSave({
        ...form,
        tags,
        sections: form.sections.map(({ title, body, image, video }) => ({
          title, body, image, video: video.trim() ? youtubeId(video) : null,
        })),
        questions: form.questions.filter((q) => q.question.trim()),
      })
    } catch (err) {
      setError(err.message) // 儲存失敗時留在編輯畫面，內容不會不見
      setBusy(false)
    }
  }

  return (
    <form className="panel form editor" onSubmit={submit}>
      <p className="notice">儲存後才會公開。</p>

      <h2>基本資料（必填）</h2>
      <label>姓名<input value={form.name} onChange={set('name')} required maxLength={40} /></label>
      <label>學校與年級
        <input value={form.school} onChange={set('school')} required maxLength={80} placeholder="例如：建華高中 三年級 數理組" />
      </label>
      <label>目標
        <input value={form.goal} onChange={set('goal')} required maxLength={80} placeholder="例如：目標：資訊工程學系" />
      </label>
      <label>性別（可不填，會公開，用來決定語音模式顯示的人物）
        <select value={form.gender} onChange={set('gender')}>
          <option value="">不填，不顯示人物</option>
          <option value="female">女</option>
          <option value="male">男</option>
        </select>
      </label>
      <label>標籤（可不填，用頓號或逗號分開）
        <input value={form.tags} onChange={set('tags')} placeholder="例如：Python、Arduino" />
      </label>

      <h2>展品（{form.sections.length} / {MAX_EXHIBITS}）</h2>
      <p className="muted">
        建立要在 3D 展台中展出的展品，填寫標題和說明後，AI 分身將根據說明回答訪客的問題。
      </p>
      {form.sections.map((s, i) => (
        <ExhibitFields key={s.key} exhibit={s} index={i} total={form.sections.length}
          onChange={(field, value) => setExhibit(s.key, field, value)}
          onMove={(step) => moveExhibit(i, step)}
          onRemove={() => setExhibits((list) => list.filter((x) => x.key !== s.key))}
          onUploading={(n) => setUploading((u) => u + n)} />
      ))}
      {form.sections.length < MAX_EXHIBITS && (
        <button type="button" onClick={() => setExhibits((list) => [...list, blankExhibit()])}>＋ 新增展品</button>
      )}

      <h2>範例問題</h2>
      <p className="muted">
        最多 {MAX_QUESTIONS} 題。
        可以設置未連上服務時的模擬回答。
      </p>
      {form.questions.map((q, i) => (
        <fieldset key={i}>
          <input aria-label={`範例問題 ${i + 1}`} value={q.question} maxLength={100}
            placeholder={`問題 ${i + 1}，例如：你在專題裡負責什麼？`}
            onChange={(e) => setQuestion(i, 'question', e.target.value)} />
          <textarea aria-label={`範例問題 ${i + 1} 的模擬回答`} rows={2} value={q.answer} maxLength={1000}
            placeholder="模擬回答（可不填）" onChange={(e) => setQuestion(i, 'answer', e.target.value)} />
        </fieldset>
      ))}

      <div className="editor-foot">
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button type="button" onClick={onCancel} disabled={busy}>取消</button>
        <button className="primary" disabled={busy || uploading > 0}>
          {busy ? '儲存中…' : uploading > 0 ? '圖片上傳中…' : '儲存'}
        </button>
      </div>
    </form>
  )
}

function ExhibitFields({ exhibit, index, total, onChange, onMove, onRemove, onUploading }) {
  const fileInput = useRef()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const name = `展品 ${index + 1}`
  const video = exhibit.video.trim() && youtubeId(exhibit.video)

  async function pickImage(event) {
    const file = event.target.files[0]
    event.target.value = '' // 同一個檔案再選一次也會觸發
    if (!file) return
    setUploading(true)
    setError('')
    onUploading(1)
    try {
      onChange('image', await uploadExhibitImage(file))
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      onUploading(-1)
    }
  }

  return (
    <fieldset className="exhibit-fields">
      <div className="section-head">
        <strong>{name}</strong>
        <button type="button" aria-label={`${name} 往前移`} disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
        <button type="button" aria-label={`${name} 往後移`} disabled={index === total - 1} onClick={() => onMove(1)}>↓</button>
        <button type="button" onClick={onRemove}>刪除</button>
      </div>
      <input aria-label={`${name} 標題`} value={exhibit.title} required maxLength={40}
        placeholder="標題，例如：智慧溫室自動澆水系統" onChange={(e) => onChange('title', e.target.value)} />
      <textarea aria-label={`${name} 說明`} rows={5} value={exhibit.body} required maxLength={3000}
        placeholder="說明：做了什麼、怎麼做、遇到什麼困難、有什麼成果…" onChange={(e) => onChange('body', e.target.value)} />

      <div className="media-fields">
        <div>
          <span className="muted">圖片（可不填）</span>
          {exhibit.image && <img className="media-preview" src={imageUrl(exhibit.image)} alt={`${name} 的圖片`} />}
          <div className="media-actions">
            <button type="button" disabled={uploading} onClick={() => fileInput.current.click()}>
              {uploading ? '上傳中…' : exhibit.image ? '更換圖片' : '上傳圖片'}
            </button>
            {exhibit.image && <button type="button" onClick={() => onChange('image', null)}>移除圖片</button>}
          </div>
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={pickImage} />
        </div>
        <label>
          <span className="muted">YouTube 影片網址（可不填）</span>
          <input value={exhibit.video} placeholder="例如：https://youtu.be/…" inputMode="url"
            onChange={(e) => onChange('video', e.target.value)} />
          {exhibit.video.trim() && (video
            ? <img className="media-preview" src={youtubeThumb(video)} alt={`${name} 的影片封面`} />
            : <span className="field-error">這不是 YouTube 影片網址</span>)}
        </label>
      </div>
      {error && <p className="notice bad" role="alert">{error}</p>}
    </fieldset>
  )
}
