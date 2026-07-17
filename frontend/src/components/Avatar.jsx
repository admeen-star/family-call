const COLORS = [
  '#6366f1',
  '#ec4899',
  '#14b8a6',
  '#f59e0b',
  '#8b5cf6',
  '#0ea5e9',
  '#ef4444',
  '#22c55e'
]

const getColor = (name) => {
  let hash = 0

  for (let index = 0; index < name.length; index += 1) {
    hash = name.charCodeAt(index) + ((hash << 5) - hash)
  }

  return COLORS[Math.abs(hash) % COLORS.length]
}

function Avatar({ name, size = 48 }) {
  const initial = name?.trim()?.charAt(0)?.toUpperCase() || '?'

  return (
    <div
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: getColor(name || '?')
      }}
      aria-label={`${name} avatar`}
    >
      {initial}
    </div>
  )
}

export default Avatar