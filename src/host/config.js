const DEFAULT_TURNS = 6
const ALLOWED_MODES = new Set(['auto', 'a', 'b'])

export function readConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const turns = Number(source.defaultTurns)
  const mode = source.isolationMode
  return {
    defaultTurns: Number.isInteger(turns) && turns >= 1 && turns <= 50 ? turns : DEFAULT_TURNS,
    isolationMode: ALLOWED_MODES.has(mode) ? mode : 'auto',
  }
}
