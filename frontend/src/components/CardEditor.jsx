import { useState } from 'react'

const MAX_SECTIONS = 12

// 給每個段落一個編號，刪除中間段落時 React 才不會弄混輸入框
let nextKey = 0
const newKey = () => (nextKey += 1)

export default function CardEditor({ content, pending, onSave, onCancel }) {
  const [form, setForm] = useState({
    ...content,
    tags: content.tags.join('、'),
    sections: content.sections.map((s) => ({ ...s, key: newKey() })),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value })
  const setSections = (sections) => setForm({ ...form, sections })
  const setSection = (key, field, value) =>
    setSections(form.sections.map((s) => (s.key === key ? { ...s, [field]: value } : s)))

  async function submit(event) {
    event.preventDefault()
    const tags = form.tags.split(/[、,，\n]/).map((t) => t.trim()).filter(Boolean)
    if (tags.length > 12 || tags.some((t) => t.length > 30)) {
      setError('標籤最多 12 個，每個最多 30 個字')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSave({ ...form, tags, sections: form.sections.map(({ title, body }) => ({ title, body })) })
    } catch (err) {
      setError(err.message) // 儲存失敗時留在編輯畫面，內容不會不見
      setBusy(false)
    }
  }

  return (
    <form className="panel form editor" onSubmit={submit}>
      {pending && <p className="notice">這張名片正在審核。儲存修改後會收回成草稿，需要重新送審。</p>}
      <label>姓名<input value={form.name} onChange={set('name')} required maxLength={40} /></label>
      <label>學校與年級<input value={form.school} onChange={set('school')} maxLength={80} placeholder="例如：建華高中 三年級 數理組" /></label>
      <label>目標<input value={form.goal} onChange={set('goal')} maxLength={80} placeholder="例如：目標：資訊工程學系" /></label>
      <label>標籤（用頓號或逗號分開）<input value={form.tags} onChange={set('tags')} placeholder="例如：Python、Arduino" /></label>

      <h2>段落</h2>
      <p className="muted">沒有填內容的段落不會公開，每段最多 3000 字。</p>
      {form.sections.map((s, i) => (
        <fieldset key={s.key}>
          <div className="section-head">
            <input aria-label={`第 ${i + 1} 段標題`} value={s.title} maxLength={60} placeholder="段落標題"
              onChange={(e) => setSection(s.key, 'title', e.target.value)} />
            <button type="button" aria-label={`刪除第 ${i + 1} 段`}
              onClick={() => setSections(form.sections.filter((x) => x.key !== s.key))}>刪除</button>
          </div>
          <textarea aria-label={`第 ${i + 1} 段內容`} rows={5} value={s.body} maxLength={3000} placeholder="寫下你的經歷…"
            onChange={(e) => setSection(s.key, 'body', e.target.value)} />
        </fieldset>
      ))}
      {form.sections.length < MAX_SECTIONS && (
        <button type="button"
          onClick={() => setSections([...form.sections, { key: newKey(), title: '', body: '' }])}>
          ＋ 新增段落
        </button>
      )}

      <div className="editor-foot">
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button type="button" onClick={onCancel} disabled={busy}>取消</button>
        <button className="primary" disabled={busy}>{busy ? '儲存中…' : '儲存草稿'}</button>
      </div>
    </form>
  )
}
