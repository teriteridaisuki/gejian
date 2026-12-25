<p align="center">
  <img src="public/clef-192.png" width="84" alt="歌笺的折纸高音谱号">
</p>

# 歌笺 · 日文歌词阅读本

听日语歌时，碰到一个不会读的汉字，抬眼就能看到假名。罗马音跟在每个词下面，中文译文放在下一行。等一首歌唱熟了，就把提示关掉，只留日文。

[先在浏览器里试试](https://gejian-jp-01a2a801.aceruri.chatgpt.site/)

## 在自己的电脑上用

1. 安装 [Node.js 24](https://nodejs.org/zh-cn/download)。这一步只做一次。
2. [下载电脑版](https://github.com/teriteridaisuki/gejian/releases/latest/download/gejian-local.zip)，把 ZIP 解压到你想放歌笺的地方。
3. 打开解压后的文件夹，按你的系统启动歌笺。

| 系统 | 怎么打开 |
| --- | --- |
| Windows | 双击 `启动歌笺.cmd`，浏览器会自动打开。 |
| macOS / Linux | 在这个文件夹里打开终端，运行 `node serve.mjs`，再点 [打开歌笺](http://127.0.0.1:43178/)。 |

用的时候让命令行窗口开着，用完关掉就好。下次从第 3 步开始。

## 搭一个自己的网站

想在手机、平板和电脑上随时打开歌笺，或者发个链接给朋友，可以用 Cloudflare Pages 搭一个网站。

1. [下载网站包](https://github.com/teriteridaisuki/gejian/releases/latest/download/gejian-web.zip)，保留 `gejian-web.zip` 原样，稍后直接上传。
2. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，打开 **Workers & Pages**，点 **Create application**。
3. 在页面下方找到 **Pages**，点 **Get started**，再选 **Drag and drop your files**。
4. 给网站起个名字，把 ZIP 拖进上传框，点 **Save and Deploy**。

部署完成后，打开生成的 `pages.dev` 网址就能读歌词了。把这个链接发给朋友，他们也能用浏览器直接打开。

## 试着加一首歌

手边只有日文歌词？点「导入歌词」→「普通日文」，把原文一行一句粘进去，填好歌名。假名和翻译可以以后慢慢补。

想看看逐词注音的效果，选「标准模板」，把这段粘进去。

```text
[歌名] 窓辺の朝
[歌手] 朝凪

{今日|きょう}[kyou]/も[mo]/{空|そら}[sora]/が[ga]/{青|あお}い[aoi]
> 今天的天空依然湛蓝
```

点「校验并编辑」，看看假名和罗马音的位置，再点「保存歌曲」。现在试试搜 `きょうもそらがあおい`，只记得读音也能找到这句。

拿 `{青|あお}い[aoi]` 来看，`あお` 标在「青」上方，`aoi` 对齐整个「青い」。词和词之间用 `/` 分开，中文翻译另起一行，以 `>` 开头。哪一项暂时没填，省略对应的标记就好。

## 歌多了，怎么整理？

- **分歌单**　打开一首歌，点「整理」，选歌单、加标签或填专辑。想给歌单改名，点歌单旁边的「…」。
- **批量导入**　在电脑上把歌词存成 UTF-8 格式的 TXT，一首一个文件，放在同一个文件夹里。用 Chrome 或 Edge 打开「曲库管理」→「选择文件夹」。以后放入新歌，点「刷新曲库」就行。重新打开页面时，再选一次文件夹。
- **保留两个版本**　编辑已关联的 TXT 时，「保存歌曲」会写回原文件。想留着原版，选「另存副本」。

## 把曲库带到另一台设备

每个浏览器各自保存曲库。比如你在电脑上整理好了歌单，想带到手机上，点「曲库管理」→「备份 JSON」，把文件发到手机，再用手机打开歌笺，点「曲库管理」→「恢复备份」。歌单、标签、收藏和阅读设置都会一起带过去。

只想分享一首歌，点歌曲右上角的「…」→「导出 TXT」就好。

<details>
<summary>从源码运行、打包和更新内置曲库</summary>

项目使用 Vue 3、TypeScript 和 Vite。装好 Git 和 Node.js 24 后，在终端运行以下命令，打开终端显示的地址。

```sh
git clone https://github.com/teriteridaisuki/gejian.git
cd gejian
npm ci
npm run dev
```

要在本机试用生产版，先运行下面三条命令，再打开[本地地址](http://127.0.0.1:43178/)。

```sh
npm test
npm run build
node serve.mjs
```

运行 `npm run pack` 会自动构建并生成 `gejian-web.zip` 与 `gejian-local.zip` 到 `../releases/v<版本号>/`。

[src/catalog/](src/catalog/) 里的 TXT 会随网站公开。每首歌用一个固定文件名，例如 `morning-window.txt`。更新歌词后，重新构建并部署 `dist/` 里的文件。读者下次打开歌笺时会自动检查更新。

</details>
