import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  CodeXml,
  ListChecks,
  Menu,
  MessageCircle,
  Plus,
  Search,
  X,
} from 'lucide-react-native'
import { Face, Faces } from '../../src/kit/face'
import { crew } from '../fixtures'

export const Demo = createContext(null)
export const useDemo = () => useContext(Demo)

export function Avatar({ id = 'mochi', size = 36 }) {
  if (id === 'team') return <Faces of={crew.map((b) => b.face)} size={size} />
  return (
    <Face
      of={crew.find((b) => b.id === id)?.face ?? { avatar: id, background: 'lilac' }}
      size={size}
    />
  )
}

export function Icon({ icon: Glyph, label, to, onClick, plain = false, children, ...rest }) {
  const { open } = useDemo()
  return (
    <button
      type="button"
      className={'rd-icon ' + (plain ? 'bare' : 'glass')}
      aria-label={label}
      title={label}
      onClick={onClick ?? (() => open(to))}
      {...rest}
    >
      {Glyph && <Glyph />}
      {children}
    </button>
  )
}

export function ChatIdentity({ avatar, name, status, tone, to, large }) {
  const { open } = useDemo()
  return (
    <button
      className="identity"
      onClick={() => open(to)}
      aria-label={status ? name + ' ' + status : name}
      aria-haspopup={to === 'bot' ? undefined : 'dialog'}
    >
      <Avatar id={avatar} size={large ? 56 : 44} />
      <b aria-live="polite">
        {status && <i className={'indicator ' + tone} />}
        <span className="cut">{name}</span>
        {status && (
          <span className="state">
            {tone !== 'pulse' && '· '}
            {status}
          </span>
        )}
      </b>
    </button>
  )
}

export function Header({ title, note, root = false, to = 'home', children, back, identity }) {
  const { open } = useDemo()
  return (
    <div className={'top ' + (identity ? 'chat-top' : root ? 'main-top' : '')}>
      {root ? (
        <Icon label="Buka menu" icon={Menu} to="drawer">
          <i className="dot" />
        </Icon>
      ) : (
        <Icon label="Kembali" icon={ArrowLeft} onClick={back ?? (() => open(to))} />
      )}
      {identity ?? (
        <div className="rd-title">
          <strong>{title}</strong>
          {note && <small>{note}</small>}
        </div>
      )}
      <div className="tools">
        {children ??
          (root && (
            <Icon label="Profil dan pengaturan" to="account">
              NW
            </Icon>
          ))}
      </div>
    </div>
  )
}

export function Row({
  icon: Glyph,
  lead,
  title,
  note,
  to,
  end,
  onClick,
  selected,
  children,
  tone = '',
  ...props
}) {
  const { open } = useDemo()
  const action = onClick ?? (to ? () => open(to) : null)
  const Tag = action ? 'button' : 'div'
  return (
    <Tag className={'rd-row ' + tone} onClick={action ?? undefined} {...props}>
      {lead ?? (Glyph && <Glyph />)}
      <span className="grow">
        <span>{title}</span>
        {note && <small>{note}</small>}
        {children}
      </span>
      {end ??
        (selected !== undefined
          ? selected && <Check className="link" size={18} />
          : action && <ChevronRight className="quiet" size={17} />)}
    </Tag>
  )
}

export function Group({ title, children, action }) {
  return (
    <section className="rd-group">
      <div className="caption">
        {title}
        {action}
      </div>
      {children}
    </section>
  )
}
export function Fold({ title, count, children, initial = true }) {
  const [expanded, set] = useState(initial)
  return (
    <section className="rd-group">
      <button className="caption" aria-expanded={expanded} onClick={() => set(!expanded)}>
        {title}
        <span>{count}</span>
        <ChevronDown size={16} style={{ transform: expanded ? '' : 'rotate(-90deg)' }} />
      </button>
      {expanded && children}
    </section>
  )
}
export function Action({ children, to, onClick, kind = '', ...props }) {
  const { open } = useDemo()
  return (
    <button className={'cta ' + kind} onClick={onClick ?? (() => open(to))} {...props}>
      {children}
    </button>
  )
}
export function Tabs({ options, active }) {
  const { open } = useDemo()
  return (
    <div className="tabs">
      {options.map(([id, label]) => (
        <button key={id} aria-pressed={id === active} onClick={() => open(id)}>
          {label}
        </button>
      ))}
    </div>
  )
}

export function Find({ value, onChange, placeholder = 'Cari', focus = false }) {
  return (
    <label className="find">
      <Search size={19} />
      <input
        autoFocus={focus}
        aria-label={placeholder}
        placeholder={placeholder}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}

export function Dock({ active }) {
  const { open } = useDemo()
  const tabs = [
    ['home', MessageCircle, 'Chat'],
    ['work', ListChecks, 'Tugas'],
    ['code', CodeXml, 'Code'],
  ]
  const plus = { home: 'new-chat', work: 'compose', code: 'new-code' }[active]
  return (
    <div className="dock">
      <nav className="glass" aria-label="Navigasi utama">
        <div
          className="thumb"
          style={{
            transform: 'translateX(' + tabs.findIndex(([id]) => active === id) * 100 + '%)',
          }}
        />
        {tabs.map(([id, Glyph, label]) => (
          <button
            key={id}
            aria-label={label}
            title={label}
            aria-current={active === id ? 'page' : undefined}
            onClick={() => open(id)}
          >
            <Glyph
              size={24}
              strokeWidth={active === id ? 2.3 : 1.8}
              fill={id === 'home' && active === id ? 'currentColor' : 'none'}
            />
            {id === 'work' && active !== id && <i className="dot" />}
          </button>
        ))}
      </nav>
      <button
        aria-label={
          active === 'code'
            ? 'Buat tugas Code'
            : active === 'work'
              ? 'Beri tugas'
              : 'Percakapan atau tugas baru'
        }
        title="Buat baru"
        className="glass plus"
        onClick={() => open(plus)}
      >
        <Plus size={27} />
      </button>
    </div>
  )
}

export function Layer({ title, children, kind = 'sheet', onClose }) {
  const { close } = useDemo()
  const dismiss = onClose ?? close
  const ref = useRef(null)
  const drag = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'layer ' + kind}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <section>
        {kind === 'sheet' && (
          <div
            className="grab"
            onPointerDown={(e) => {
              drag.current = e.clientY
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerUp={(e) => {
              if (drag.current != null && e.clientY - drag.current > 44) dismiss()
              drag.current = null
            }}
          />
        )}
        <div className="sheet-top">
          <strong>{title}</strong>
          <Icon icon={X} label="Tutup" onClick={dismiss} />
        </div>
        {children}
      </section>
    </dialog>
  )
}

export function Swipe({ children, to, title, action, shown, onAction }) {
  const { open } = useDemo()
  const start = useRef(null)
  const [reveal, set] = useState(false)
  return (
    <div
      className="swipe"
      onPointerDown={(e) => {
        start.current = e.clientX
      }}
      onPointerUp={(e) => {
        if (start.current === null) return
        if (start.current - e.clientX > 35) to ? open(to) : set(true)
        if (e.clientX - start.current > 35) set(false)
        start.current = null
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        to ? open(to) : set(!reveal)
      }}
    >
      <div className={shown || reveal ? 'shift' : ''}>{children}</div>
      {shown || reveal ? (
        <button
          className="swipe-btn"
          onClick={() => {
            onAction()
            set(false)
          }}
        >
          {action}
        </button>
      ) : (
        <button className="more" aria-label={title} onClick={() => (to ? open(to) : set(true))}>
          •••
        </button>
      )}
    </div>
  )
}
