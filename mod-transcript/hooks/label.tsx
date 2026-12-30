// mod-transcript / hooks/label.tsx, by v-amorim
// Draws a fold line's colored label that folds its section on click.
import type { ClientModule } from 'claude-code'

import type { BarMessage, BarProps } from './bar'
import { postClick, postTip } from './entry'
import text from './text'

// One run of a label: uncolored parts take the line's own color, dim at rest and `hover` under the pointer.
export type LabelPart = { text: string; color?: string; bold?: boolean }

export type LabelProps = BarProps & { parts: LabelPart[]; isDim: boolean; hover: string; rest?: string; tip?: { label: string; text: string } }

// A Button label is one plain string, so a colored label is a Client that folds on click.
const Label: ClientModule<LabelProps, boolean> = (props, surface) => {
  const { Text } = surface.elements
  surface.onPointer(event => {
    const isOver = event.type !== 'leave'
    const changed = isOver !== (surface.state === true)
    if (changed) surface.setState(isOver)
    if (event.type === 'down' && event.button === 'left') postClick(surface, { type: 'fold', kind: props.kind, id: props.id } satisfies BarMessage)
    else if (changed) postTip(surface, `label-${props.id}`, isOver ? { glyph: '', label: props.tip?.label ?? text.tipLabel[props.kind], text: props.tip?.text ?? text.tipFold[props.kind] } : null)
  })
  const isOver = surface.state === true
  return (
    <Text wrap="truncate-end">
      {props.parts.map((part, n) => (
        <Text key={`part-${n}`} color={part.color ?? (isOver ? props.hover : props.rest)} bold={part.bold} dimColor={!part.color && props.isDim && !isOver}>
          {part.text}
        </Text>
      ))}
    </Text>
  )
}

export default Label
