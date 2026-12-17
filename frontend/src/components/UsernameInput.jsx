// 名片網址的輸入框，註冊和個人資料頁共用。格式要和後端 auth.py 的 UsernameRequest 一致。
export default function UsernameInput(props) {
  return (
    <input name="username" required minLength={3} maxLength={30} autoComplete="off" autoCapitalize="none"
      pattern="[A-Za-z0-9][A-Za-z0-9\-]*" title="只能使用英文字母、數字和 -" placeholder="例如：xiaoming" {...props} />
  )
}
