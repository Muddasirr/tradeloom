import { useState, type FormEvent } from 'react'
import { errorMessage, signedIn, useAppDispatch, useLoginMutation, useRegisterMutation } from '../store'

export function AuthPage() {
  const dispatch = useAppDispatch()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [login, loginState] = useLoginMutation()
  const [register, registerState] = useRegisterMutation()
  const state = mode === 'login' ? loginState : registerState

  async function submit(e: FormEvent) {
    e.preventDefault()
    const result = mode === 'login'
      ? await login({ email: form.email, password: form.password })
      : await register(form)
    if (result.data) dispatch(signedIn(result.data))
  }

  const field = (key: keyof typeof form, label: string, type = 'text') => (
    <label className="flex flex-col gap-1 text-xs text-slate-400">
      {label}
      <input
        type={type}
        required
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className="rounded border border-line bg-black/30 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
      />
    </label>
  )

  return (
    <main className="grid min-h-full place-items-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-3xl font-bold text-white">trade<span className="text-sky-400">loom</span></h1>
        <p className="mb-6 text-sm text-slate-400">
          Paper-trade five demo stocks on a live order book. Every account starts with Rs 1,000,000.
        </p>
        <form onSubmit={submit} className="panel flex flex-col gap-3 p-5">
          {mode === 'register' && field('name', 'Name')}
          {field('email', 'Email', 'email')}
          {field('password', 'Password', 'password')}
          {state.error && <p role="alert" className="text-xs text-down">{errorMessage(state.error)}</p>}
          <button disabled={state.isLoading} className="rounded-md bg-sky-500 py-2.5 font-semibold text-black hover:bg-sky-400 disabled:opacity-50">
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <button
          onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
          className="mt-4 w-full text-center text-sm text-slate-400 hover:text-white"
        >
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>
      </div>
    </main>
  )
}
