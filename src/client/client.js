// dsh-temp-chat 前端（经典脚本，React 由宿主提供）
//
// 形态参照官方 dsh-client-ui-subagent 的 sidebar-chat：
//   资源 dsh-resource://tempchat/session/<id>?parent=<pid>
//   → 右栏 tab 类型（patterns 匹配该资源）
//   → tab 正文用 SessionProvider 包住会话，渲染 conversation.content（embedded）
// 这样浮窗里就是**真正的对话界面**（消息流、输入框、工具卡片、审批），不用自己重写。
;(function () {
  var PLUGIN = 'dsh-temp-chat'
  var API_PREFIX = '/api/temp-chat'
  var ADDRESS = 'dsh-resource://tempchat/session/'
  var CONVERSATION_SLOT = 'tempchat.conversation'

  window.__ModuleLoader__.load({
    id: PLUGIN,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      // 当前临时会话（每个父会话只允许一个），用订阅让按钮与面板同步刷新
      var activeState = { sessionId: null, parentSessionId: null, tabId: null, turns: 0 }
      var activeRoot = null // 浮动面板里我们的容器，关闭前用它读真实矩形
      var listeners = new Set()
      function setActive(patch) {
        activeState = Object.assign({}, activeState, patch)
        listeners.forEach(function (notify) { try { notify() } catch (_e) {} })
      }
      function useActive() {
        var pair = React.useState(0)
        var bump = pair[1]
        React.useEffect(function () {
          var notify = function () { bump(function (n) { return n + 1 }) }
          listeners.add(notify)
          return function () { listeners.delete(notify) }
        }, [])
        return activeState
      }

      // ── 资源地址 ──────────────────────────────────────────────────
      function tempAddress(sessionId, parentSessionId) {
        var query = new URLSearchParams({ parent: parentSessionId || '' })
        return ADDRESS + encodeURIComponent(sessionId) + '?' + query.toString()
      }

      function parseAddress(value) {
        var url
        try { url = new URL(value) } catch (_e) { return undefined }
        if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== 'tempchat') return undefined
        var parts = url.pathname.split('/').filter(Boolean)
        if (parts.length !== 2 || parts[0] !== 'session') return undefined
        try {
          return { sessionId: decodeURIComponent(parts[1]), parentSessionId: url.searchParams.get('parent') || '' }
        } catch (_e) { return undefined }
      }

      function untilAbort(signal) {
        if (signal.aborted) return Promise.resolve()
        return new Promise(function (resolve) {
          signal.addEventListener('abort', function () { resolve() }, { once: true })
        })
      }

      // ── RPC ───────────────────────────────────────────────────────
      function call(path, body) {
        return window.fetch(API_PREFIX + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body || {}),
        })
          .then(function (r) {
            return r.text().then(function (text) {
              if (!r.ok) {
                // 路由不存在时网关返回的是纯文本（例如 not found），不能按 JSON 解析
                throw new Error('HTTP ' + r.status + '：' + String(text || '').slice(0, 160))
              }
              try {
                return JSON.parse(text)
              } catch (_e) {
                throw new Error('响应不是 JSON：' + String(text || '').slice(0, 160))
              }
            })
          })
          .then(function (payload) {
            if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || '请求失败')
            return payload.value
          })
      }

      // ── 会话渲染（照搬官方 sidebar-chat 的三层）────────────────────
      function FixedChat(props) {
        return h(React.Fragment, null, props.renderSlot('conversation.session', { view: 'chat' }))
      }

      function ConversationPanel(props) {
        var session = props.useSession(function (v) { return v })
        var conversation = props.useConversation(function (v) { return v })
        var activeTargets = conversation && conversation.activeTargets ? conversation.activeTargets.size > 0 : false
        var activeNow = activeTargets || (!session.blank && !session.awaitingFirstTurn) || session.running
        var shellPhase = activeNow ? 'active' : session.promptAttempted ? 'engaging' : 'blank'
        var settling = shellPhase === 'blank' && session.openState === 'loading'
        var hero = shellPhase === 'blank' && session.openState === 'open'
        var phase = settling ? 'settling' : hero ? 'hero' : 'active'
        try {
          return props.renderFactorySlot('conversation.content', { variant: 'embedded', phase: phase, hero: hero }, {
            slots: { views: FixedChat },
          })
        } catch (error) {
          return h('div', {
            style: { padding: 12, fontSize: 12, color: 'crimson', whiteSpace: 'pre-wrap' },
          }, '临时对话渲染失败：' + (error && error.message))
        }
      }

      function SidebarTab(props) {
        var info = props.useTabInfo()
        var contentId = info && info.tab ? info.tab.contentId : null
        var rootRef = React.useRef(null)
        var resource = null
        try {
          if (props.useResource && contentId) resource = props.useResource(contentId)
        } catch (error) {
          console.warn('[temp-chat] resource unavailable', error)
        }
        var ready = !!(resource && resource.value !== undefined)

        // 会话已经不在了（上次崩溃/强退留下的 tab）：3 秒后自动关掉这个空标签
        React.useEffect(function () {
          if (ready) return undefined
          var timer = window.setTimeout(function () {
            try {
              var actions = info && info.tab && info.tab.actions
              if (actions && typeof actions.close === 'function') actions.close()
            } catch (_e) {}
          }, 3000)
          return function () { window.clearTimeout(timer) }
        }, [ready])

        var failure = resource && resource.failure
        var statusLine = 'temp-chat · ready=' + (ready ? '1' : '0')
          + ' · provider=' + (typeof props.SessionProvider)
          + ' · renderSlot=' + (typeof props.renderSlot)
          + (failure ? ' · err=' + JSON.stringify(failure) : '')
          + (contentId ? ' · id=' + String(contentId).slice(-24) : ' · id=null')

        if (!ready) {
          return h('div', { style: { padding: 12, fontSize: 12, lineHeight: 1.8 } },
            h('div', { style: { opacity: 0.6, marginBottom: 6 } }, statusLine),
            h('div', { style: { opacity: 0.85 } }, '临时对话未就绪。'))
        }
        var parsedAddress = parseAddress(String(contentId || ''))
        var bringState = React.useState(false)
        var bringing = bringState[0]
        var setBringing = bringState[1]

        function bringBack() {
          if (bringing) return
          setBringing(true)
          call('/bring-back', {
            parentSessionId: parsedAddress && parsedAddress.parentSessionId,
            sessionId: resource.value.sessionId,
          })
            .then(function (value) {
              window.alert('已把结论带回主对话' + (value && value.mode === 'summary' ? '（模型总结版）' : '') + '。')
            })
            .catch(function (error) { window.alert('带回失败：' + error.message) })
            .then(function () { setBringing(false) })
        }

        return h('div', {
          ref: rootRef,
          style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' },
        },
        h('div', { style: { padding: '2px 8px', fontSize: 11, opacity: 0.55, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } },
          statusLine + ' · session=' + String(resource.value.sessionId || '').slice(-12)),
        h('button', {
          type: 'button',
          title: '让模型把这段讨论总结成结论，再写回主对话',
          disabled: bringing,
          onClick: bringBack,
          style: {
            position: 'absolute', right: 12, top: 52, zIndex: 6,
            padding: '4px 10px', fontSize: 12, lineHeight: '20px',
            borderRadius: 999, border: '1px solid var(--dsh-border, #ddd)',
            background: 'var(--dsh-surface, #fff)', cursor: bringing ? 'default' : 'pointer', opacity: bringing ? 0.6 : 0.9,
          },
        }, bringing ? '总结中…' : '总结并带回'),
        h(props.SessionProvider, { session: resource.value.reference },
          props.renderSlot(CONVERSATION_SLOT, {})))
      }

      // ── 会话头部按钮 ───────────────────────────────────────────────
      function TempButton(props) {
        var active = useActive()
        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]
        var statusState = React.useState({ ready: true, reason: null })
        var status = statusState[0]
        var setStatus = statusState[1]
        var mine = active.parentSessionId === props.sessionId || (!active.parentSessionId && !!active.sessionId)

        React.useEffect(function () {
          call('/status').then(setStatus).catch(function () {})
        }, [])

        function closeTab(tabId) {
          try {
            var target = tabId
            if (!target && props.ctx.sidebarRight.active) {
              var tab = props.ctx.sidebarRight.active()
              if (tab && tab.kind === 'tempchat') target = tab.id
            }
            if (target) props.ctx.sidebarRight.close(target)
          } catch (error) {
            console.warn('[temp-chat] close tab failed', error)
          }
        }

        function rollback(sessionId) {
          setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
          call('/close', { sessionId: sessionId }).catch(function () {})
        }

        function start() {
          setBusy(true)
          call('/open', { mode: 'with-context', parentSessionId: props.sessionId })
            .then(function (value) {
              setActive({
                sessionId: value.sessionId,
                parentSessionId: props.sessionId,
                turns: value.turns,
                tabId: null,
              })
              openWith(value.sessionId)
            })
            .catch(function (error) { window.alert('无法开启临时对话：' + error.message) })
            .then(function () { setBusy(false) })
        }

        // 就开在右侧栏里：不浮动、不指定矩形，位置与宽度交给侧栏自己
        function openWith(sessionId) {
          var address = tempAddress(sessionId, props.sessionId)
          try {
            props.ctx.sidebarRight.openResource(address)
          } catch (error) {
            rollback(sessionId)
            throw error
          }
          try {
            var tab = props.ctx.sidebarRight.active ? props.ctx.sidebarRight.active() : null
            if (tab && tab.kind === 'tempchat') setActive({ tabId: tab.id })
          } catch (_e) {}
        }

        function stop() {
          var sessionId = active.sessionId
          var tabId = active.tabId
          if (!sessionId) return
          setBusy(true)
          call('/close', { sessionId: sessionId })
            .then(function (result) {
              if (!result.closed) {
                var stopped = result.steps && result.steps.stopped
                window.alert(stopped
                  ? '会话已停止，但没有完全释放：' + (result.reason || '未知原因') + '\n重启 DSH 后会清理干净。'
                  : '关闭未完成：' + (result.reason || '未知原因'))
                return
              }
              closeTab(tabId)
              // 关掉标签后把这一列收回去，否则会留下一个空侧栏
              try {
                var bar = props.ctx.sidebarRight
                if (bar && typeof bar.isExpanded === 'function' && typeof bar.toggleExpanded === 'function' && bar.isExpanded()) {
                  bar.toggleExpanded()
                }
              } catch (error) {
                console.warn('[temp-chat] collapse sidebar failed', error)
              }
              setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
            })
            .catch(function (error) { window.alert(String(error.message)) })
            .then(function () { setBusy(false) })
        }

        return h('button', {
          type: 'button',
          className: 'dsh-temp-chat-btn',
          disabled: busy || !status.ready,
          title: status.ready
            ? (mine ? '关闭并丢弃这段临时对话' : '开一个不进侧栏、关闭即销毁的临时对话')
            : ('临时对话不可用：' + (status.reason || '未就绪')),
          onClick: function () { mine ? stop() : start() },
        }, status.ready ? (mine ? '关闭临时' : '临时') : '临时（不可用）')
      }

      // ── 注册 ──────────────────────────────────────────────────────
      function register(ctx) {
        // 页面刷新后旧的临时会话可能还在 host 里跑：启动即全部清掉（设计：刷新 = 关闭）
        call('/close-all', {}).then(function (result) {
          if (result && result.total) console.info('[temp-chat] closed orphans on load', result)
        }).catch(function () {})

        // 资源 + 右栏 tab：等服务就绪再注册（缺 inject 会静默不执行，这是第一版的坑）
        ctx.inject(['resources', 'sidebarRightTabs', 'sessions', 'slots', 'sidebarRight'], function (scope) {
          try {
          scope.effect(function () {
            return scope.resources.register({
              protocol: 'tempchat',
              async *open(resourceAddress, options) {
                console.info('[temp-chat] resource open', resourceAddress)
                var parsed = parseAddress(resourceAddress)
                if (parsed === undefined) throw new Error('temp-chat: invalid address ' + resourceAddress)
                var signal = options.signal
                if (signal.aborted) return
                // 按普通会话 id retain。不要回落到子代理地址：
                // 那条路会让 UI 把它当子会话，输入框变只读（表现就是"没有聊天框"）。
                var reference = null
                var lastError = null
                for (var attempt = 0; attempt < 6 && reference === null; attempt += 1) {
                  try {
                    reference = scope.sessions.retain(parsed.sessionId, { source: 'tempChat', signal: signal })
                  } catch (error) {
                    lastError = error
                    if (signal.aborted) return
                    await new Promise(function (resolve) { window.setTimeout(resolve, 150) })
                  }
                }
                if (reference === null) {
                  console.error('[temp-chat] retain failed', lastError)
                  throw lastError ?? new Error('无法打开临时会话')
                }
                try {
                  console.info('[temp-chat] resource retained', parsed.sessionId)
                  yield { ok: true, value: { sessionId: parsed.sessionId, reference: reference } }
                  await untilAbort(signal)
                } catch (error) {
                  console.error('[temp-chat] resource failed', error)
                  throw error
                } finally {
                  reference.release()
                }
              },
            })
          }, PLUGIN + ': resources')

          scope.effect(function () {
            var dispose = scope.sidebarRightTabs.register({
              id: PLUGIN,
              kind: 'tempchat',
              patterns: [ADDRESS + '**'],
              priority: 'builtin',
              canOpen: function (address) { return parseAddress(address) !== undefined },
              title: function () { return '临时对话' },
            })
            console.info('[temp-chat] tab type registered')
            return dispose
          }, PLUGIN + ': tab type')

          scope.effect(function () {
            return scope.slots.inject('sidebar.right.pane.tab', function () {
              var children = {}
              children[CONVERSATION_SLOT] = { kind: 'single', scope: 'session' }
              var disposers = []
              // 正文既可能按类型 id 查，也可能按 kind 查——两个都注册，命中哪个算哪个
              ;[PLUGIN, 'tempchat'].forEach(function (key) {
                try {
                  disposers.push(scope.slots.register({ name: 'sidebar.right.pane.tab', key: key, children: children }, SidebarTab))
                } catch (error) {
                  console.warn('[temp-chat] tab body key failed', key, error)
                }
              })
              return function () {
                disposers.forEach(function (dispose) { try { dispose() } catch (_e) {} })
              }
            })
          }, PLUGIN + ': tab body')

          scope.effect(function () {
            return scope.slots.inject(CONVERSATION_SLOT, function () {
              return scope.slots.register({ name: CONVERSATION_SLOT }, ConversationPanel)
            })
          }, PLUGIN + ': conversation slot')

          // 直接关掉 tab（而不是点我们的按钮）时，也要把 host 会话关掉
          scope.effect(function () {
            if (!scope.sidebarRight || typeof scope.sidebarRight.registerCloseHandler !== 'function') {
              return function () {}
            }
            return scope.sidebarRight.registerCloseHandler('tempchat', function () {
              var sessionId = activeState.sessionId
              if (!sessionId) return
              call('/close', { sessionId: sessionId }).then(function (result) {
                if (result.closed) setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
              }).catch(function () {})
            })
          }, PLUGIN + ': tab close handler')
          } catch (error) {
            console.error('[temp-chat] 注册失败', error)
            window.alert('[temp-chat] 注册失败：' + (error && error.message))
          }
        })

        ctx.inject(['conversation'], function (scope) {
          scope.effect(function () {
            return scope.slots.register({
              name: 'conversation.session.header.actions',
              id: PLUGIN + '-button',
              order: -10,
              inject: function (sessionId) { return { sessionId: sessionId, ctx: ctx } },
            }, TempButton)
          }, PLUGIN + ': header button')
        })
      }

      return { inject: ['slots', 'sidebarRight'], apply: register }
    },
  })
})()
