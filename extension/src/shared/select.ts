import { h, icon } from './dom.ts'

export interface Option<T extends string> {
  value: T
  label: string
  /** Shown apart from the others, under this heading. */
  group?: string
  disabled?: boolean
}

/** A list that opens from a button. The focus stays on the button and screen readers follow `aria-activedescendant`. */
export function select<T extends string>(props: { id: string; 'aria-label': string }, options: Option<T>[], value: T, choose: (value: T) => void): HTMLElement {
  const { id, 'aria-label': name } = props
  const chosen = options.findIndex((option) => option.value === value)
  const items = options.map(({ label, group, disabled }, i) =>
    h(
      'div',
      {
        id: `${id}-${i}`,
        role: 'option',
        'aria-selected': String(i === chosen),
        ...(disabled && { 'aria-disabled': 'true' }),
        click: () => pick(i),
        pointermove: () => active !== i && move(i),
      },
      label,
      ...(i === chosen ? [icon('check')] : group && !disabled ? [icon('save')] : []),
    ),
  )
  const list = h('div', { class: 'list', id: `${id}-list`, role: 'listbox', popover: 'auto', 'aria-label': name })
  for (const [i, item] of items.entries()) {
    const { group } = options[i]!
    if (!group) list.append(item)
    else if (group === options[i - 1]?.group) list.lastElementChild!.append(item)
    else list.append(h('div', { role: 'group', 'aria-label': group }, h('div', { class: 'heading', 'aria-hidden': 'true' }, group), item))
  }
  const button = h(
    'button',
    { ...props, type: 'button', role: 'combobox', 'aria-haspopup': 'listbox', 'aria-controls': list.id, 'aria-expanded': 'false', keydown: (event) => onKey(event as KeyboardEvent) },
    options[chosen]?.label ?? '',
    icon('more'),
  )
  button.popoverTargetElement = list

  let active = -1
  let typed = ''
  let last = 0

  list.addEventListener('mousedown', (event) => event.preventDefault())
  // Before it is shown: the next key can arrive earlier than the event that says it is there.
  list.addEventListener('beforetoggle', ({ newState }) => {
    button.ariaExpanded = String(newState === 'open')
    move(newState === 'open' ? Math.max(0, chosen) : -1)
    typed = ''
  })
  list.addEventListener('toggle', () => items[active]?.scrollIntoView({ block: 'nearest' }))

  function move(to: number) {
    items[active]?.classList.remove('active')
    active = to
    const item = items[to]
    item?.classList.add('active')
    item?.scrollIntoView({ block: 'nearest' })
    button.setAttribute('aria-activedescendant', item?.id ?? '')
  }

  function pick(i: number) {
    if (options[i]!.disabled) return
    list.hidePopover()
    if (i !== chosen) choose(options[i]!.value)
  }

  function onKey(event: KeyboardEvent) {
    const { key } = event
    if (event.ctrlKey || event.metaKey) return
    const end = items.length - 1
    const to = { ArrowDown: Math.min(active + 1, end), ArrowUp: Math.max(active - 1, 0), Home: 0, End: end }[key]
    if (!list.matches(':popover-open')) {
      if (key !== 'ArrowDown' && key !== 'ArrowUp') return
      button.click()
    } else if (to !== undefined) move(to)
    else if (key === 'Enter' || key === ' ') pick(active)
    else if (key === 'Escape') list.hidePopover()
    else if (key === 'Tab') return list.hidePopover()
    else if (key.length === 1) {
      typed = (event.timeStamp - last < 600 ? typed : '') + key.toLowerCase()
      last = event.timeStamp
      const found = options.findIndex(({ label }) => label.toLowerCase().startsWith(typed))
      if (found >= 0) move(found)
    } else return
    event.preventDefault()
  }

  return h('div', { class: 'select' }, button, list)
}
