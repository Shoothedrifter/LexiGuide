'use strict'

const form = document.querySelector('#login-form')
const username = document.querySelector('#username')
const password = document.querySelector('#password')
const remember = document.querySelector('#remember')
const toggle = document.querySelector('#toggle-password')
const submit = document.querySelector('#login-submit')
const error = document.querySelector('#login-error')
const progress = document.querySelector('#login-status')

toggle.addEventListener('click', () => {
  const reveal = password.type === 'password'
  password.type = reveal ? 'text' : 'password'
  toggle.setAttribute('aria-label', reveal ? '隐藏密码' : '显示密码')
})

function clearError() {
  error.textContent = ''
  for (const field of [username, password]) {
    field.removeAttribute('aria-invalid')
    field.removeAttribute('aria-errormessage')
  }
}

function showError(message, field) {
  error.textContent = message
  if (field) {
    field.setAttribute('aria-invalid', 'true')
    field.setAttribute('aria-errormessage', error.id)
    field.focus()
  }
}

function setBusy(busy) {
  submit.disabled = busy
  submit.textContent = busy ? '正在登录…' : '登录'
  progress.textContent = busy ? submit.textContent : ''
  username.readOnly = password.readOnly = remember.disabled = busy
}

username.addEventListener('input', clearError)
password.addEventListener('input', clearError)
form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (submit.disabled) return
  clearError()
  if (!username.value.trim()) return showError('请输入用户名。', username)
  if (!password.value) return showError('请输入团队密码。', password)

  setBusy(true)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  let success = false
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-LexiGuide-Client': 'web' },
      body: JSON.stringify({
        username: username.value.trim(),
        password: password.value,
        remember: remember.checked,
      }),
      signal: controller.signal,
    })
    if (response.status === 200 && (await response.json().catch(() => null))?.ok === true) {
      password.value = ''
      // The HttpOnly cookie cannot be read from JS. Confirm the browser sends
      // it before navigating, so disabled cookies never cause a login loop.
      const check = await fetch('/api/health', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      })
      if (check.status === 401) {
        showError('浏览器未保留登录状态，请允许本站使用 Cookie 后重试。')
        return
      }
      if (!check.ok) {
        showError('暂时无法确认登录状态，请稍后刷新页面。')
        return
      }
      progress.textContent = '登录成功，正在进入…'
      window.location.reload()
      success = true
      return
    }
    switch (response.status) {
      case 401:
        showError('用户名或密码错误，请检查后重试。', password)
        break
      case 429:
        showError('登录尝试过于频繁，请稍后再试。')
        break
      case 400:
        showError('登录信息格式有误，请检查用户名和密码。')
        break
      case 403:
        showError('登录请求被拒绝，请刷新页面后重试。')
        break
      default:
        showError('登录服务暂时不可用，请稍后再试。')
    }
  } catch (cause) {
    showError(cause.name === 'AbortError'
      ? '登录请求超时，请稍后重试。'
      : '无法连接到服务器，请检查网络后重试。')
  } finally {
    clearTimeout(timeout)
    if (!success) setBusy(false)
  }
})

submit.disabled = false
