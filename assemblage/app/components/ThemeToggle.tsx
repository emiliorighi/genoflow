'use client'

import { Moon, Sun } from 'lucide-react'
import { useTheme } from './theme'

/** Icon button that flips between the dark and light theme. Shows the icon of the theme it switches to. */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = `Switch to ${next} theme`
  return (
    <button
      type="button"
      className={`icon-button theme-toggle ${className}`.trim()}
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      suppressHydrationWarning
    >
      {theme === 'dark' ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
    </button>
  )
}
