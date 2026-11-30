# 发布清单（GitHub 路线）

`npmjs.com` 的注册页被 DataDome 拦着，但 **DSH 本来就能直接从 GitHub 装插件**，不需要 npm。这条路只要一个 GitHub 账号。

装的时候长这样：

```powershell
dsh plugin --profile desktop add github:Jjp-520/dsh-temp-branch
```

DSH 的安装器认三种地址：`github:用户/仓库`、完整 git 地址、以及带 `#path:/子目录` 的写法（包不在仓库根目录时才需要）。本仓库根目录就是插件包，所以第一种就够。

---

## 0. 已经准备好的

| 项 | 状态 |
|---|---|
| 包名 | `dsh-temp-branch`（四处已同步：package.json、cordis.patch.yml、plugin.js、测试断言） |
| 展示元数据 | `locale/en.json`、`locale/zh.json`、`icon.svg`（36×36 蓝橙双气泡） |
| 许可证 | `LICENSE`（MIT） |
| 本地提交 | 已提交到 `main`，并打了标签 `v0.1.0` |
| 发行包 | `dsh-temp-branch-v0.1.0.zip`（66 KB，可直接挂到 Release） |
| 测试 | 14 个文件全绿 |

还差：你的 GitHub 账号、一个空仓库。

## 1. 注册 GitHub

<https://github.com/signup>。国内直连一般可用；如果页面打不开，用手机热点或换 DNS 再试，不要用要登录的代理。

## 2. 建一个空仓库

网页右上角 **+ → New repository**：

- Repository name：`dsh-temp-branch`
- Public（必须公开，别人才能装）
- **不要**勾 Add a README / .gitignore / license —— 本地已经有内容了

建完会给你一个地址，形如：

```text
https://github.com/Jjp-520/dsh-temp-branch.git
```

## 3. 把本地仓库推上去

在 `D:\dsh_test\dsh-temp-chat` 里执行（remote 已经加好了，只剩两条 push）：

```powershell
cd D:\dsh_test\dsh-temp-chat

git remote add origin https://github.com/Jjp-520/dsh-temp-branch.git
git push -u origin main
git push origin v0.1.0
```

第一次 push 会弹浏览器登录，或者要你填 **Personal Access Token**（GitHub 从 2021 年起不接受账号密码）：

1. GitHub → 头像 → Settings → Developer settings → Personal access tokens → **Tokens (classic)**；
2. Generate new token，勾 `repo` 权限，过期时间设 90 天；
3. 复制那串 `ghp_...`，push 时当密码粘贴。

> token 只用来 push，别写进任何文件、别提交进仓库。

## 4. 发一个 Release（挂 zip）

仓库页 → 右侧 **Releases → Create a new release**：

- Choose a tag：选 `v0.1.0`（已经推上去了）
- Title：`v0.1.0`
- 说明：见下一节，可直接复制
- 附件：把 `D:\dsh_test\dsh-temp-branch-v0.1.0.zip` 拖进去
- Publish release

zip 是给不想装 Git 的人的：下载 → 解压 → 插件页「添加插件」→ 选文件夹。

## 5. 让插件能被搜到

仓库页 → 右上 **⚙ Settings** 旁边的 **About** → 齿轮 → **Topics** 填：

```text
dsh-plugin  deepseek-harness  dsh  sidebar  plugin
```

`dsh-plugin` 是硬性约定，DSH 的插件搜索扫的就是这个 topic。Description 建议一句：

> 在右侧栏开一个可丢弃的临时对话旁支：不进会话列表，关闭即删除，结论可带回主线。

## 6. 别人怎么装

```powershell
# 默认装 main 最新
dsh plugin --profile desktop add github:Jjp-520/dsh-temp-branch

# 锁到发版那一次提交（推荐写给用户）
dsh plugin --profile desktop add github:Jjp-520/dsh-temp-branch#v0.1.0
```

插件面板「添加插件」里也能直接粘这一串。

装完必须**完全退出 DSH**（含托盘）再启动。

> 依赖：目标机器要装 Git（安装器要用它拉仓库）。没有 Git 的用户走 zip 那条路。

## 7. 以后升级

```powershell
# 改代码 → 改 version → 提交
git add -A
git commit -m "feat: ..."
git tag v0.1.1
git push origin main
git push origin v0.1.1
```

再去 Releases 发一个新版。用户重装一次即更新（`dsh plugin add` 同一地址会刷新）：

```powershell
dsh plugin --profile desktop add github:Jjp-520/dsh-temp-branch
```

## 8. 踩坑对照

| 现象 | 原因 | 处理 |
|---|---|---|
| push 要密码 | GitHub 不接受账号密码 | 用 Personal Access Token 当密码 |
| `Repository not found` | 仓库名/用户名写错，或仓库是 Private | 核对地址，改成 Public |
| `src refspec main does not match` | 本地没有 main 分支 | `git branch -M main` 后重推 |
| 装上但插件列表没有 | 装完没重启 | 完全退出 DSH（含托盘） |
| `Couldn't find package` | 仓库根目录没有 package.json | 确认包在根目录，否则用 `#path:/子目录` |
| 中文文件名乱码 | 换行/编码不对 | 仓库已加 `.gitattributes`，如仍乱码检查 `core.autocrlf` |

## 9. 以后想发 npm（可选）

有了 npm 账号（或托人代发）随时能补一条 npm 通道，命令在旧版清单里：`npm.cmd publish`。GitHub 这条路不依赖它，先跑起来再说。

---

## 10. 上架 dsh-market / 插件市场（走 awesome-dsh-plugin 的 PR）

`dshmarket` 自己**不是**目录：每次打开它都去拉 `https://awesome-dsh-plugin.com/plugins.json`，而那份数据来自
<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin> 仓库的 `data/plugins/`。所以「让插件在市场里出现」= 给那个仓库提一个 PR，加**一个 YAML 文件**。合并后站点重新生成、市场下次打开就能搜到（官方说法：通常一天内）。

### 10.1 提 PR 之前的前置条件

| 条件 | 本仓库状态 |
|---|---|
| `package.json` 里声明 `dsh.bundle`（不是只有 `dsh.client`） | ✅ package.json:45-56，`bundle.patch` 指 `./cordis.patch.yml` |
| 仓库根目录有 `cordis.patch.yml` | ✅ |
| 仓库里有真实可跑的代码（不收占位/纯 README 仓库） | ✅ |
| 仓库创建满 1 天 | ⚠️ 2026-11-30T13:34Z 创建，12-01T13:34Z 之后才能过 CI |
| 仓库带 `dsh-plugin` topic | ⚠️ 目前 `topics: []`，见第 5 节，必须补 |

### 10.2 文件内容

路径必须是 `data/plugins/<owner>__<repo>.yml`（`__` 两个下划线），所以文件名是
`data/plugins/Jjp-520__dsh-temp-branch.yml`：

```yaml
url: https://github.com/Jjp-520/dsh-temp-branch
name: Jjp-520/dsh-temp-branch
category: session
description:
  en: "Opens a throwaway side conversation in the right sidebar: hidden from the session list, deleted when closed, and its conclusion can be carried back into the main conversation."
  zh: 在右侧栏开一个可丢弃的临时对话：不进会话列表，关闭即删除，可一键把结论带回主对话。
icon: https://raw.githubusercontent.com/Jjp-520/dsh-temp-branch/main/assets/icon-180.png
```

几条硬规矩（都是 CI 直接判红叉的）：

- 英文描述里有 `: `（冒号+空格）**必须加引号**，否则 YAML 当成嵌套键解析失败；
- `description.en` 必填、单行、以句号结尾；不要写营销词，描述会被拿去对着代码核；
- `category` 只能取这些值之一：`agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun`；
- 文件里**不要写注释**，注释会变成条目数据的一部分；
- 只改自己这一个文件，别动别人的条目；
- 可选字段 `icon`（必须是 GitHub 图床上的 **png/jpg/jpeg/webp**，矢量图不收；本仓库的 `assets/icon-180.png` 已生成并推送，直接用上面那行即可）和 `tarball`（本插件能从源码装，不需要它）。

### 10.3 提 PR 的两种方式

网页版（不用装任何东西）：

1. 打开 <https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/fork>，fork 到自己账号；
2. 在自己的 fork 里 **Add file → Create new file**，文件名填 `data/plugins/Jjp-520__dsh-temp-branch.yml`；
3. 粘贴上面的 YAML → Commit changes → 回到 fork 首页点 **Contribute → Open pull request**。

本地版（能先用 CI 同一套校验自查）：

```powershell
git clone https://github.com/Jjp-520/awesome-dsh-plugin   # 你的 fork
cd awesome-dsh-plugin
# 放入 data/plugins/Jjp-520__dsh-temp-branch.yml
npm ci
node scripts/generate-readme.mjs   # 跑的就是 CI 的条目校验，非零退出会打印原因
```

### 10.4 合并之后别人怎么装到

条目里没有 npm 包、也没有 tarball 时，市场给的安装目标就是 GitHub 地址，等价于：

```powershell
dsh plugin --profile desktop add github:Jjp-520/dsh-temp-branch
```

以后发了 npm 包（第 9 节），**条目里什么都不用改**：目录会从 registry 自动把包和仓库关联起来（前提是包的 `repository` 字段指回本仓库），随后市场才有下载量和版本号。注意条目里**不能**手写 `npm:` 字段——那是未定义键，校验会直接拒（"unknown field"）。

---

README、`package.json` 里的地址已经填成 `Jjp-520/dsh-temp-branch`，不用再改。
