interface EqualiserProps {
  playing: boolean
  label?: string
}

export function Equaliser({ playing, label }: EqualiserProps) {
  return (
    <span
      className={playing ? 'eq is-playing' : 'eq'}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="eq__bar eq__bar--1" />
      <span className="eq__bar eq__bar--2" />
      <span className="eq__bar eq__bar--3" />
    </span>
  )
}
