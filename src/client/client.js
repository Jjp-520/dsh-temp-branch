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
      var lastSessionId = null // 最近一次渲染会话头部时的 sessionId（给右下角圆圈用）
      var hostCtx = null // register(ctx) 拿到的宿主上下文；右下角圆圈在 React 之外，只能靠它
      var opening = false // 圆圈点过一次后先锁住，避免连点开出两个会话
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
        // 所有 hook 必须在任何条件 return 之前：上次把 useState 放在提前 return 之后，
        // ready 翻转时钩子数量变化，组件直接崩掉、面板空白。
        // 存的是“正在执行哪种带回”：null | 'raw' | 'summary'，两个按钮共用一个状态。
        var bringPair = React.useState(null)
        var bringing = bringPair[0]
        var setBringing = bringPair[1]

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

        if (!ready) {
          return h('div', { style: { padding: 12, fontSize: 13, opacity: 0.7 } }, '临时对话已结束')
        }
        var parsedAddress = parseAddress(String(contentId || ''))

        function bringBack(mode) {
          if (bringing) return
          setBringing(mode)
          var sessionId = resource.value.sessionId
          call('/bring-back', {
            parentSessionId: parsedAddress && parsedAddress.parentSessionId,
            sessionId: sessionId,
            mode: mode,
          })
            .then(function (value) {
              var how = value && value.mode === 'summary' ? '（模型总结版）' : '（最后一条回答原文）'
              window.alert('已带回主对话' + how + '。')
            })
            .catch(function (error) { window.alert('带回失败：' + error.message) })
            .then(function () { setBringing(null) })
        }

        // 普通函数，不是组件——不引入 hook，可以安全地在条件 return 之后定义
        function bringButton(mode, label, busyLabel, title) {
          var mine = bringing === mode
          return h('button', {
            type: 'button',
            title: title,
            disabled: !!bringing,
            onClick: function () { bringBack(mode) },
            style: {
              padding: '5px 12px', fontSize: 12, lineHeight: '20px',
              borderRadius: 999,
              border: '1px solid transparent',
              background: 'var(--dsh-accent, var(--dsh-color-accent, #2f6fed))',
              color: '#fff',
              boxShadow: '0 2px 8px rgba(47,111,237,.25)',
              cursor: bringing ? 'default' : 'pointer',
              opacity: mine ? 0.6 : bringing ? 0.75 : 1,
            },
          }, mine ? busyLabel : label)
        }

        return h('div', {
          ref: rootRef,
          style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' },
        },
        h('div', {
          style: {
            position: 'absolute', left: 12, top: 52, zIndex: 6,
            display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8,
          },
        },
        bringButton('raw', '带回原文', '带回中…', '把最后一条回答原样写回主对话（不调模型，最快）'),
        bringButton('summary', '总结并带回', '总结中…', '让模型把这段讨论总结成结论，再写回主对话')),
        h(props.SessionProvider, { session: resource.value.reference },
          props.renderSlot(CONVERSATION_SLOT, {})))
      }

      // ── 开启前的模式选择（独立 DOM 弹层，不走 React，避免被头部裁切）──
      function askTempMode() {
        return new Promise(function (resolve) {
          var overlay = document.createElement('div')
          overlay.setAttribute('data-temp-chat-dialog', '1')
          overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;'
            + 'justify-content:center;background:rgba(0,0,0,.28);'

          var card = document.createElement('div')
          card.style.cssText = 'position:relative;min-width:300px;max-width:380px;padding:16px;border-radius:12px;'
            + 'background:var(--dsh-surface,#fff);color:inherit;box-shadow:0 12px 40px rgba(0,0,0,.25);'
            + 'font-size:13px;line-height:1.7;'

          var title = document.createElement('div')
          title.textContent = '开启临时对话'
          title.style.cssText = 'font-weight:600;font-size:14px;margin-bottom:6px;'

          var desc = document.createElement('div')
          desc.textContent = '要把当前对话最近 6 轮作为上下文带进去吗？'
          desc.style.cssText = 'opacity:.7;margin-bottom:12px;'

          function close(value) {
            document.removeEventListener('keydown', onKey)
            overlay.remove()
            resolve(value)
          }
          function makeButton(label, value, primary) {
            var button = document.createElement('button')
            button.type = 'button'
            button.textContent = label
            button.style.cssText = 'display:block;width:100%;margin:6px 0;padding:8px 10px;border-radius:8px;'
              + 'cursor:pointer;font-size:13px;'
              + (primary
                ? 'border:none;background:#2f6fed;color:#fff;'
                : 'border:1px solid var(--dsh-border,#ddd);background:transparent;color:inherit;')
            button.addEventListener('click', function () { close(value) })
            return button
          }
          function onKey(event) {
            if (event.key === 'Escape') close(null)
          }

          var closeX = document.createElement('button')
          closeX.type = 'button'
          closeX.textContent = '×'
          closeX.setAttribute('aria-label', '关闭')
          closeX.style.cssText = 'position:absolute;top:6px;right:10px;border:none;background:transparent;'
            + 'font-size:18px;line-height:1;cursor:pointer;color:inherit;opacity:.6;'
          closeX.addEventListener('click', function () { close(null) })

          card.appendChild(title)
          card.appendChild(desc)
          card.appendChild(makeButton('是，带上上下文（最近 6 轮）', 'with-context', true))
          card.appendChild(makeButton('否，从空对话开始', 'fresh', false))
          card.appendChild(makeButton('取消', null, false))
          card.appendChild(closeX)

          overlay.addEventListener('click', function (event) {
            if (event.target === overlay) close(null)
          })
          document.addEventListener('keydown', onKey)
          overlay.appendChild(card)
          document.body.appendChild(overlay)
        })
      }

      // ── 输入框旁的圆形入口（原型）──────────────────────────────────
      function startTempChat(ctx, parentSessionId, mode) {
        return call('/open', { mode: mode, parentSessionId: parentSessionId }).then(function (value) {
          setActive({
            sessionId: value.sessionId,
            parentSessionId: parentSessionId,
            turns: value.turns,
            tabId: null,
          })
          var address = tempAddress(value.sessionId, parentSessionId)
          var tab = null
          try {
            ctx.sidebarRight.openResource(address)
            tab = ctx.sidebarRight.active ? ctx.sidebarRight.active() : null
          } catch (error) {
            setActive({ sessionId: null, parentSessionId: null, tabId: null, turns: 0 })
            call('/close', { sessionId: value.sessionId }).catch(function () {})
            throw error
          }
          if (tab && tab.kind === 'tempchat') setActive({ tabId: tab.id })
          return value
        })
      }

      // 从会话列表里找"当前正在看"的会话（官方插件用的同一招）
      function currentSessionId(ctx) {
        try {
          var snapshot = ctx.sessions.list.getSnapshot()
          var byId = snapshot && snapshot.byId
          if (!byId) return undefined
          var ids = Object.keys(byId).filter(function (id) {
            var row = byId[id]
            return row && row.retainedBy && row.retainedBy.mainView > 0
          })
          return ids.length === 1 ? ids[0] : undefined
        } catch (_e) {
          return undefined
        }
      }

      function TempCircles() {
        var active = useActive()
        // 已经在临时对话里就不再显示入口：两个圆圈只在“主对话”里出现
        if (active && active.sessionId) return null
        function go(mode) {
          var parentSessionId = lastSessionId || (hostCtx ? currentSessionId(hostCtx) : undefined)
          if (!hostCtx || !parentSessionId) {
            window.alert('拿不到当前会话：先在左侧选中一个对话，再点这里。')
            return
          }
          if (opening) return
          opening = true
          Promise.resolve()
            .then(function () { return startTempChat(hostCtx, parentSessionId, mode) })
            .catch(function (error) {
              window.alert('无法开启临时对话：' + (error && error.message ? error.message : error))
            })
            .then(function () { opening = false })
        }
        function circle(mode, color, label, title) {
          return h('button', {
            type: 'button',
            title: title,
            'aria-label': title,
            onClick: function () { go(mode) },
            style: {
              width: 30, height: 30, borderRadius: '50%', border: 'none', padding: 0,
              background: color, color: '#fff', fontSize: 11, lineHeight: '30px', textAlign: 'center',
              cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.18)', pointerEvents: 'auto',
            },
          }, label)
        }
        return h('div', {
          style: {
            position: 'fixed', right: 10, bottom: '176px', zIndex: 10000,
            display: 'flex', flexDirection: 'row', gap: 8, alignItems: 'center',
            pointerEvents: 'none',
          },
        },
        circle('with-context', '#2f6fed', '带', '带上下文开临时对话（最近 6 轮）'),
        circle('fresh', '#f59e0b', '空', '不带上下文，从空对话开始'))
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
        lastSessionId = props.sessionId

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

        function start(mode) {
          setBusy(true)
          call('/open', { mode: mode, parentSessionId: props.sessionId })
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
          onClick: function () {
            if (mine) { stop(); return }
            askTempMode().then(function (mode) {
              if (mode) start(mode)
            })
          },
        }, status.ready ? (mine ? '关闭临时' : '临时') : '临时（不可用）')
      }

      // ── 注册 ──────────────────────────────────────────────────────
      function register(ctx) {
        hostCtx = ctx // 给 React 之外的浮动圆圈用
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
                // 按普通会话 id retain：传子代理地址会让 UI 把它当子会话而变只读
                var reference
                try {
                  reference = scope.sessions.retain(parsed.sessionId, { source: 'tempChat', signal: signal })
                } catch (error) {
                  console.warn('[temp-chat] retain by id failed, falling back to address', error)
                  reference = scope.sessions.retain({
                    parentSessionId: parsed.parentSessionId,
                    childSessionId: parsed.sessionId,
                    mode: 'unknown',
                  }, { source: 'tempChat', signal: signal })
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

          // 输入框旁的圆形入口（原型）：横向排在右下角，每日推文按钮上方
          scope.effect(function () {
            return scope.slots.inject('shell.overlay', function () {
              return scope.slots.register({
                name: 'shell.overlay',
                id: PLUGIN + '-circles',
                order: 110,
              }, TempCircles)
            })
          }, PLUGIN + ': floating circles')
        })
      }

      return { inject: ['slots', 'sidebarRight'], apply: register }
    },
  })
})()
