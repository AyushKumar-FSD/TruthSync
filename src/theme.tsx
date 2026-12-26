import { useState } from 'react'
import { ChevronDown, Monitor, Moon, Sun } from 'lucide-react'

const themes = {
  system: { label: 'System default', icon: Monitor },
  light: { label: 'Light', icon: Sun },
  dark: { label: 'Dark', icon: Moon },
}
type Theme = keyof typeof themes
const saved = localStorage.getItem('truthsync-theme')
const initial = saved === 'light' || saved === 'dark' ? saved : 'system'
document.documentElement.dataset.theme = initial

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.theme as Theme)
  const { label, icon: Icon } = themes[theme]

  function select(value: Theme) {
    document.documentElement.dataset.theme = value
    setTheme(value)
    localStorage.setItem('truthsync-theme', value)
  }

  return (
    <label className="btn select theme-picker" title={'Theme · ' + label}>
      <Icon />
      <span>{label}</span>
      <ChevronDown />
      <select aria-label="Theme" value={theme} onChange={(event) => select(event.target.value as Theme)}>
        {Object.entries(themes).map(([value, option]) => (
          <option key={value} value={value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}
