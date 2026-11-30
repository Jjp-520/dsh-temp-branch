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

README、`package.json` 里的地址已经填成 `Jjp-520/dsh-temp-branch`，不用再改。
