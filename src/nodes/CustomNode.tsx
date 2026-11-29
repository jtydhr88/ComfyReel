import type { NodeProps } from '@xyflow/react'

import { ParamsForm } from '../actionkit/ParamsForm'
import { promptInput } from '../actionkit/io'
import type { ActionDef } from '../actionkit/types'
import { nodeMissing } from '../actions/node'
import { useActions } from '../actions/store'
import { ACTION_UI } from '../actions/ui/controls'
import { ActionInputs, ActionPicker, Extras, PullPrimary, ResultView, storedKind, useUpstream } from '../actions/ui/NodeParts'
import { CUSTOM_WIDTH } from '../canvas/layout'
import { currentOutput, useReel, type NodeOf } from '../canvas/store'
import { canGenerate } from '../generation/generate'
import { run, useCancelling } from '../generation/jobs'
import { RefNotice } from '../generation/ui/Warnings'
import { t } from '../platform/i18n'
import { confirmRegenerate } from '../script/ui/confirm'
import { IconArrowUp, IconRefresh, IconStop } from '../ui/icons'
import { attempt } from '../ui/Toast'
import { Failure, Running, Stale, stopJob } from './JobStatus'
import { NodeShell } from './NodeShell'
import { Pager } from './Pager'
import '../styles/actions.css'

function Body({ node, def }: { node: NodeOf<'custom'>; def: ActionDef }) {
  const patch = useReel((s) => s.patch)
  useUpstream(node.id)
  const cancelling = useCancelling((s) => !!s[node.id])
  const prompt = promptInput(def.io)
  const src = currentOutput(node)
  const kind = def.io.outputs[0]?.kind
  const running = !!node.data.job
  const missing = nodeMissing(node, def)
  const ready = canGenerate(node)
  const go = () => (running ? attempt(stopJob(node)) : ready && !cancelling && void confirmRegenerate(node).then((ok) => ok && run(node.id)))
  return (
    <div className="cr-act-node">
      {(src || running || node.data.error) && (
        <div className="cr-act-result">
          {src && kind && <ResultView node={node} kind={kind} src={src} />}
          <Running node={node} />
          <Pager node={node} />
          <Failure node={node} covered={!!src} />
          <Stale node={node} />
        </div>
      )}
      <Extras node={node} def={def} />
      {prompt && (
        <textarea
          className="cr-act-prompt nodrag nowheel"
          value={node.data.prompt}
          placeholder={prompt.label}
          aria-label={prompt.label}
          onChange={(e) => patch(node.id, { prompt: e.target.value })}
        />
      )}
      <div className="cr-act-form nodrag nopan nowheel">
        <ParamsForm io={def.io} values={node.data.values ?? {}} onChange={(values) => patch(node.id, { values })} t={t} ui={ACTION_UI} />
      </div>
      <ActionInputs node={node} def={def} />
      {missing.length > 0 && <small className="cr-notice is-warn">{t('actions.missing', missing.join(', '))}</small>}
      <div className="cr-act-bar">
        <small className="cr-act-desc" title={def.description}>{def.description}</small>
        <button className="cr-act-icon nodrag" title={t('actions.node.change')} aria-label={t('actions.node.change')} onClick={() => patch(node.id, { action: undefined })}>
          <IconRefresh size={14} />
        </button>
        <PullPrimary node={node} def={def} />
        <button className={`cr-act-run nodrag${running ? ' is-running' : ''}`} disabled={!running && (!ready || cancelling)} onClick={go}>
          {running ? <IconStop /> : <IconArrowUp size={14} />}{t(running ? 'gen.stop' : 'actions.node.run')}
        </button>
      </div>
      {node.selected && <RefNotice />}
    </div>
  )
}

function Unbound({ node }: { node: NodeOf<'custom'> }) {
  const src = currentOutput(node)
  return (
    <div className="cr-act-node">
      {src && (
        <div className="cr-act-result">
          <ResultView node={node} kind={storedKind(src)} src={src} />
          <Pager node={node} />
        </div>
      )}
      <ActionPicker node={node} gone={!!node.data.action} />
    </div>
  )
}

export function CustomNode(props: NodeProps<NodeOf<'custom'>>) {
  const node = props as unknown as NodeOf<'custom'>
  const def = useActions((s) => s.list.find((a) => a.id === node.data.action))
  return <NodeShell node={node} width={CUSTOM_WIDTH}>{def ? <Body node={node} def={def} /> : <Unbound node={node} />}</NodeShell>
}
