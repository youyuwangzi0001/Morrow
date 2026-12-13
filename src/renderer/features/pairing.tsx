import './pairing.css'
import { Copy, QrCode, RefreshCw, ShieldOff, Smartphone, Trash2, Unplug } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  PAIR_REQUEST_PREFIX,
  PAIR_TTL_MS,
  deviceLabel,
  deviceListPhase,
  formatPairedAt,
  pairPanelView,
  parsePairRequest,
  revokeConfirmText
} from '@shared/pair-panel'
import type { PairDeviceView, PairIssueResult, Result } from '@shared/types'
import { Badge, Button, IconButton, Switch, TextArea } from '../components'
import { errorText } from '../components'
import { useAppStore } from '../store'
export function PairingTab(): React.JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const notify = useAppStore((s) => s.notify)
  const copyText = useAppStore((s) => s.copyText)
  const [request, setRequest] = useState('')
  const [ticket, setTicket] = useState<PairIssueResult | null>(null)
  const [issuing, setIssuing] = useState(false)
  const [issueError, setIssueError] = useState<string | null>(null)
  const [devices, setDevices] = useState<PairDeviceView[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticket) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [ticket])
  const loadDevices = useCallback(async (): Promise<void> => {
    setListLoading(true)
    setListError(null)
    try {
      const result = (await window.morrow.relayPair.list()) as Result<PairDeviceView[]>
      if (!result.ok) {
        setListError(result.error.message)
        setDevices([])
        return
      }
      setDevices(result.data)
    } catch (err) {
      setListError(errorText(err, '读取已配对设备失败。'))
      setDevices([])
    } finally {
      setListLoading(false)
    }
  }, [])
  useEffect(() => {
    void loadDevices()
  }, [loadDevices])
  useEffect(() => {
    const off = window.morrow.relayPair.onChanged((next) => {
      setDevices(next)
      setListError(null)
      setListLoading(false)
    })
    return off
  }, [])
  useEffect(() => {
    if (settings.relayEnabled) void loadDevices()
  }, [settings.relayEnabled, loadDevices])
  const view = useMemo(() => pairPanelView(ticket, now), [ticket, now])
  const requestParse = useMemo(() => (request.trim() ? parsePairRequest(request) : null), [request])
  const listPhase = deviceListPhase({ loading: listLoading, error: listError, devices })
  const toggleRelay = async (next: boolean): Promise<void> => {
    try {
      await updateSettings({ relayEnabled: next })
    } catch (err) {
      void err
    }
  }
  const issue = async (): Promise<void> => {
    setIssueError(null)
    const parsed = parsePairRequest(request)
    if (!parsed.ok) {
      setIssueError(parsed.reason)
      return
    }
    setIssuing(true)
    try {
      const result = (await window.morrow.relayPair.issue({
        deviceId: parsed.deviceId ?? `phone-${Date.now().toString(36)}`,
        phonePubKey: parsed.pubKey
      })) as Result<PairIssueResult>
      if (!result.ok) {
        setIssueError(result.error.message)
        return
      }
      setTicket(result.data)
      setNow(Date.now())
    } catch (err) {
      setIssueError(errorText(err, '生成配对码失败。'))
    } finally {
      setIssuing(false)
    }
  }
  const revoke = async (device: PairDeviceView): Promise<void> => {
    if (!window.confirm(revokeConfirmText(device))) return
    setRevokingId(device.deviceId)
    try {
      const result = (await window.morrow.relayPair.revoke(device.deviceId)) as Result<{ revoked: boolean }>
      if (!result.ok) {
        notify('error', result.error.message)
        return
      }
      if (!result.data.revoked) {
        notify('warning', '这台设备已经不在配对列表里了，刷新一下就好。')
      } else {
        notify('success', `已撤销「${deviceLabel(device)}」`)
      }
      await loadDevices()
    } catch (err) {
      notify('error', errorText(err, '撤销失败。'))
    } finally {
      setRevokingId(null)
    }
  }
  return (
    <div className="st-pair">
      <p className="st-hint">
        手机装好 Morrow 安卓版后，用这里的配对码连上这台电脑。之后手机上能实时看到进度、也能派任务过来。
      </p>
      {}
      <div className="st-setting-row">
        <div className="st-setting-copy">
          <span className="st-setting-label">远程通道</span>
          <span className="st-setting-desc">
            打开后这台电脑才会接受手机连接。默认关闭；关掉时端口不会保留。
          </span>
        </div>
        <Switch
          checked={settings.relayEnabled}
          onChange={(next) => void toggleRelay(next)}
          label="远程通道"
        />
      </div>
      {!settings.relayEnabled ? (
        <div className="st-pair-gate">
          <Unplug size={18} strokeWidth={1.5} aria-hidden />
          <div>
            <p className="st-pair-gate-title">远程通道现在是关的</p>
            <p className="st-pair-gate-desc">
              打开上面的开关再回来。关着的时候生成配对码会失败 —— 那不是电脑坏了。
            </p>
          </div>
        </div>
      ) : (
        <>
          {}
          <h3 className="st-section-title st-pair-step">第一步 · 从手机拿到配对请求</h3>
          <p className="st-hint">
            在手机上打开「设置 → 配对」，点「复制配对请求」，把那串以 {PAIR_REQUEST_PREFIX} 开头的内容粘到这里。
          </p>
          <TextArea
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            rows={3}
            className="st-pair-request"
            placeholder={`${PAIR_REQUEST_PREFIX}eyJkZXZpY2VJZCI6...`}
            aria-label="手机配对请求"
          />
          {requestParse && !requestParse.ok ? <p className="st-pair-error">{requestParse.reason}</p> : null}
          <div className="st-pair-actions">
            <Button
              variant="gold"
              icon={<QrCode size={13} strokeWidth={1.5} />}
              loading={issuing}
              disabled={!request.trim() || (requestParse !== null && !requestParse.ok)}
              onClick={() => void issue()}
            >
              生成配对码
            </Button>
          </div>
          {issueError ? <p className="st-pair-error">{issueError}</p> : null}
          {}
          {ticket ? (
            <>
              <h3 className="st-section-title st-pair-step">
                第二步 · 把配对码交给手机
                {view.phase === 'expired' ? <Badge tone="danger">已过期</Badge> : null}
                {view.phase === 'live' && view.urgent ? <Badge tone="warning">快没时间了</Badge> : null}
              </h3>
              {view.hint ? (
                <p className={view.phase === 'expired' ? 'st-pair-warn' : 'st-pair-error'}>{view.hint}</p>
              ) : null}
              {view.phase === 'live' ? (
                <>
                  <div className="st-pair-countdown" aria-live="polite">
                    <div className="st-pair-countdown-bar">
                      <span
                        className={view.urgent ? 'is-urgent' : ''}
                        style={{ width: `${Math.round(view.remainingRatio * 100)}%` }}
                      />
                    </div>
                    <span className={`st-pair-countdown-num mono ${view.urgent ? 'is-urgent' : ''}`}>
                      剩余 {view.remainingSeconds} 秒
                    </span>
                  </div>
                  {}
                  {ticket.relayHint ? (
                    <p className="st-hint">
                      手机将连接 <code className="mono">{ticket.relayHint}</code>（需在同一局域网）
                    </p>
                  ) : (
                    <p className="st-pair-error">
                      配对码里没有连接地址：局域网直连没起来，或本机没有可用的私网 IPv4。手机侧会拒绝保存 —— 先检查网络与端口占用，再重新生成。
                    </p>
                  )}
                  <div className="st-pair-code-row">
                    <span className="st-pair-code mono">{ticket.code}</span>
                    <span className="st-pair-code-label">
                      电脑上显示这六位；手机输入后两边核对。
                    </span>
                  </div>
                  <div className="st-pair-qr-box">
                    <span className="st-pair-qr-label">
                      配对码文本 · {ticket.qr.length} 字符（整段复制）
                    </span>
                    <code className="mono selectable st-pair-qr-text">{ticket.qr}</code>
                    <IconButton label="复制配对码" size={26} onClick={() => void copyText(ticket.qr)}>
                      <Copy size={12} strokeWidth={1.5} aria-hidden />
                    </IconButton>
                  </div>
                </>
              ) : (
                <div className="st-pair-expired">
                  <ShieldOff size={18} strokeWidth={1.5} aria-hidden />
                  <div>
                    <p className="st-pair-gate-title">这张配对码已经失效</p>
                    <p className="st-pair-gate-desc">配对码只有 {Math.round(PAIR_TTL_MS / 1000)} 秒有效期。重新生成一张，手机上用新的那张。</p>
                  </div>
                </div>
              )}
              <div className="st-pair-actions">
                <Button
                  variant={view.phase === 'expired' ? 'gold' : 'secondary'}
                  icon={<RefreshCw size={13} strokeWidth={1.5} />}
                  loading={issuing}
                  disabled={requestParse !== null && !requestParse.ok}
                  onClick={() => void issue()}
                >
                  {view.phase === 'expired' ? '重新生成' : '换一张'}
                </Button>
              </div>
            </>
          ) : (
            <p className="st-hint">还没生成配对码。上面粘好请求后点「生成配对码」。</p>
          )}
        </>
      )}
      {}
      <h3 className="st-section-title st-pair-step">已配对的手机</h3>
      {listPhase === 'loading' ? (
        <p className="st-hint">正在读取…</p>
      ) : listPhase === 'error' ? (
        <p className="st-pair-error">{listError}</p>
      ) : listPhase === 'empty' ? (
        <p className="st-hint">还没有配对的手机。配对成功后，这里会列出来，随时可以撤销。</p>
      ) : (
        <ul className="st-pair-devices">
          {devices.map((d) => (
            <li key={d.deviceId} className="st-pair-device">
              <Smartphone size={15} strokeWidth={1.5} aria-hidden />
              <div className="st-pair-device-copy">
                <span className="st-pair-device-name">{deviceLabel(d)}</span>
                <span className="st-pair-device-meta mono">{formatPairedAt(d.pairedAt)}</span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 size={12} strokeWidth={1.5} />}
                loading={revokingId === d.deviceId}
                onClick={() => void revoke(d)}
              >
                撤销
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="st-hint st-pair-foot">
        撤销后，那台手机下一次请求会立刻被拒绝，需要重新配对。手机丢了或被借走时，第一件事就是来这里撤销。
      </p>
    </div>
  )
}
