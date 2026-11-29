# ComfyReel

[English](README.md) | 中文

一个免费、开源的 AI 影视创作画布，完全跑在你自己的 ComfyUI 上：节点画布（React + React Flow）里，剧本、角色、分镜、片段、音乐和配音都是节点；ComfyReel Agent 可以用工具在画布上干活；所有图片、视频、音频模型都在本地运行。不需要账号，不需要积分，不依赖云端。

每个功能都有带截图的文档：**[comfyreel.org](https://comfyreel.org)**。

![ComfyReel 画布上的一部短片：剧本、角色、分镜、片段和成片](docs-site/images/canvas.webp)

## 功能

- **画布**：文本、图片、视频、音频、剧本、定调素材、智能剪辑、3D 导演和参考节点；连线就是引用；文本节点可以导入 Word、PDF、Markdown 和文本文件并改写文字；分组支持一键运行、预设、故事板宫格、合并，以及把组里的片段拼接成一段视频；对整个选择的操作（新建连好的节点、存入资产库、下载全部）；可保存自己提示词的提示词库；可自定义的节点工具栏；空画布上的起步连线；故事板视图里的卡片可以拖到生成器和 ComfyReel Agent 上；版本历史、回收站、评分和跨标签页同步。
- **生成**：Qwen Image 2.1 和 Z-Image Turbo 出图，支持参考图、@ 提及、标记、预设和多个 LoRA 叠加；MiniMax H3 视频，支持多个 LoRA 叠加（文生、图生、首尾帧、全能参考最多 17 张图 + 3 段视频 + 3 段音频、按原声音轨生成画面、音频驱动、30 到 300 秒的长视频且各段之间无跳变、刷新后可续跑、对口型和按音轨生成的视频与整首歌一样长，最长 5 分钟；多镜头视频按镜头表分时切换；多帧关键帧视频在你设定的时间经过 2 到 8 张图；一次最多 4 条，分到多台 ComfyUI 上同时跑），提示词里可以写运镜预设标记和特效；提示词优化带审阅对话框。
- **影视指导**：图片和视频节点上的一排选择器：风格（23 种带样片的影视风格，以及自己用提示词和 LoRA 建的风格）、配色（16 套内置配色、从图片取色、带配色规则的色轮）、构图（13 种带示意图的取景）、相机（机身、镜头、焦距、光圈，每项可单独设为自动）、视频还有剪辑节奏（9 种剪法）；定调素材节点把同一套选择带给整组镜头。
- **图片工具**：人像和氛围（带示例图）、无缝全景及取景（可用键盘环视）、多角度、打光、宫格和设定板、高清（一个配置好的节点，由你运行）、带拖拽手柄的扩图、局部重绘、擦除、抠图、裁剪、填充画幅、改字、样机、可命名元素的元素编辑、图层分离、宫格切分、标注。
- **视频工具**：样片转正片（以极速样片为准，按完整质量重新生成，走位、运镜和节奏不变）、高清、片段重拍、延长、拉片、带快捷键的截取、裁剪、动作捕捉、任意长度视频去字幕（只改字幕所在的地方，帧数、帧率和声音与原片一致）、音频和分轨分离、音效提取、只移除指定或标记的物体、分两步的主体修改（先把参考帧当图片修改，修改前后并排显示，再用 Wan VACE 或 MiniMax H3 带到整段视频；可以点选部位、框选或画笔圈出区域（需要固定镜头），也可以整段修改；只把改动的区域贴回去，声音和时长与原片一致）、主体替换、视频转绘、智能抠像、创意片头、叠放的截帧。
- **音频**：音乐（ACE-Step）、音效（Stable Audio Open）、配音（Kokoro）、声音克隆（CosyVoice 3）、音色设计（VoxCPM2）、26 个可试听的内置音色（14 个 Kokoro 发音人和 12 个设计音色，如旁白、老人、孩子、反派）、声音特效、停顿和语气词、带降噪的麦克风录音、截取、变速，以及智能或自定义切分成一个多片段节点。
- **剧本和故事板**：从大纲、故事或参考视频生成剧本节点；分镜表带实体引用和台词，角色 / 场景 / 道具资产，每批生成一个新的故事板或视频分组；剧本按章节逐段写作并审阅。
- **智能剪辑**：多轨时间线，支持转场、画中画、字幕和动态文字、AI 剪辑，可导出 MP4、Premiere XML 或剪映草稿。
- **3D 导演**：人偶、道具、灯光、按真实焦段选镜头的机位、全景、高斯泼溅、动作捕捉、关键帧动画、代码面板，还能把手机当虚拟相机；截图可直接渲染成画面和视频，整段运镜能变成深度运动参考来生成视频。
- **角色和资产**：角色造型室（从描述、导入的图片或已有角色创建；头像、脸部、眼神光、带实时深度预览的标记、造型、每个状态一个声音）、12 个内置角色（写实、动漫、3D 卡通和插画风格），带设定图、简介和声音，可复制到你的角色库或作为新角色的起点；主体库、带循环预览的风格和特效库、20 种带循环预览的运镜、生成历史。
- **ComfyReel Agent**：一个 agent（见下文），通过 MCP 使用上面的所有功能，支持多问题表单、带实时节点表的计划、逐个节点过目的生成、提示词建议卡片、多集剧本逐集确认、一键拼成片、跨画布工作、可展开的思考过程、对话成果汇总，以及图片、视频、音频、PDF 和 Word 附件。

## 安装

克隆到 `ComfyUI/custom_nodes/`，重启 ComfyUI，打开 `http://127.0.0.1:8188/comfyreel/`：

```
cd ComfyUI/custom_nodes
git clone https://github.com/jtydhr88/ComfyReel
```

构建好的页面在 `dist/`；改了 `src/` 之后用 `npm install && npm run build` 重新构建。唯一的 Python 依赖是手机相机证书用的 `cryptography`（ComfyUI Manager 没装上的话执行 `pip install -r requirements.txt`）。

不在 git 里的可选资源：

```
node scripts/fetch-scene3d.mjs
node scripts/fetch-fonts.mjs
```

`fetch-scene3d.mjs` 从 ComfyReel 旁边的 [ComfyTV](https://github.com/jtydhr88/ComfyTV) 检出目录（或你指定的文件夹）复制 3D 导演用的绑定角色和动画片段（Quaternius 的 Universal Base Characters 和 Universal Animation Library，CC0）。`fetch-fonts.mjs` 把一组精选的开源许可（OFL / Apache）拉丁和中日韩字体连同许可证下载到 `assets/fonts/`，用于字幕和文字。

项目、版本历史和 agent 对话保存在 SQLite 数据库 `user/__comfyreel/data.db` 里。旧版本的项目（`comfyreel/projects/` 和 `comfyreel/versions/` 下的 JSON 文件）会在第一次打开 ComfyReel 时自动导入，原文件保留。界面语言跟随 ComfyUI（英文或中文）。

## 工作流和模型

画布上的每个操作都会通过 ComfyUI 的 `/prompt` 运行 `workflows/` 里的一份 API 工作流，或 `src/` 里拼出的工作流。缺文件的模型和工具会被禁用，并提示缺少的文件名。文件夹都在 `ComfyUI/models/` 下；完整列表见[模型](https://comfyreel.org/zh/guides/models)页。

| 功能 | 模型 / 自定义节点 |
|---|---|
| 图片生成和大部分图片工具 | Qwen Image 2.1：`qwen_image_2.1_int8_convrot`（diffusion_models）、`qwen3vl_8b_int8_convrot`（text_encoders）、`qwen_image_2.1_vae_bf16`（vae） |
| 快速出图 | Z-Image Turbo：`z_image_turbo_bf16`、`qwen_3_4b`、`ae` |
| 多角度 | [`qwen-image-2.1-qma-camera-angles`](https://huggingface.co/gribbliest/qwen-image-2.1-qma-camera-angles)（loras） |
| 图层 | `qwen_image_layered_bf16`、`qwen_image_layered_vae`、`qwen_2.5_vl_7b_fp8_scaled` |
| 高清（图片和视频） | `4x-UltraSharp.pth`（upscale_models） |
| 抠图、抠像、样机 | `birefnet.safetensors`（background_removal）；样机深度用 [jtydhr88/comfyui_controlnet_aux](https://github.com/jtydhr88/comfyui_controlnet_aux) |
| 擦除、移动物体 | [comfyui-inpaint-nodes](https://github.com/Acly/comfyui-inpaint-nodes)、`big-lama.pt`（inpaint）；擦除再用 Qwen Image 2.1 精修 |
| 元素编辑、选脸、点击 / 文字选区、角色头像 | `sam3.1_multiplex_fp16.safetensors`（checkpoints） |
| 视频 | MiniMax H3：`minimax_h3_fl2va_pruned_int8_convrot`（diffusion_models）、`minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16`（loras）、`qwen3vl_32b_minimax_h3_nvfp4_awq`（text_encoders）、`minimax_h3_video_vae_fp16`、`minimax_h3_audio_vae_fp32`（vae） |
| 参考视频模式 | `minimax_h3_ref2va_pruned_int8_convrot`（diffusion_models）、`minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16`（loras） |
| 动作捕捉 | `minimax_h3_fun_controlnet_union_pruned_int8_convrot`（model_patches）、comfyui_controlnet_aux、[ComfyUI-VideoHelperSuite](https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite) |
| 主体修改、视频编辑 | 参考帧用 Qwen Image 2.1 修改；之后用 Wan 2.2 Fun VACE（下一行，快速）或上面的参考视频模型（高质量，整段修改也用它）；SAM 3 找标记区域和挡在前面的人 |
| 转绘、主体移除 / 替换、快速主体修改 | Wan 2.2 Fun VACE 14B 高噪和低噪、lightx2v 4 步 LoRA、`umt5_xxl_fp8_e4m3fn_scaled`、`wan_2.1_vae`、SAM 3、ComfyUI-VideoHelperSuite |
| 去字幕、agent 物体移除 | LTX 2.3（`ltx-2.3-22b-dev-fp8`、`gemma_3_12B_it_fp4_mixed`、IC-LoRA）、[jtydhr88/ComfyUI-LTXVideo](https://github.com/jtydhr88/ComfyUI-LTXVideo)、[jtydhr88/ComfyUI-KJNodes](https://github.com/jtydhr88/ComfyUI-KJNodes) |
| 音乐 / 音效 | `ace_step_v1_3.5b` / `stable-audio-open-1.0` + `t5-base` |
| 配音 | [comfyui-kokoro](https://github.com/stavsap/comfyui-kokoro) |
| 声音克隆 | [jtydhr88/ComfyUI-Easy-IndexTTS2](https://github.com/jtydhr88/ComfyUI-Easy-IndexTTS2)（IndexTTS 2，优先：可控情绪和稳定度）或 [jtydhr88/ComfyUI_FL-CosyVoice3](https://github.com/jtydhr88/ComfyUI_FL-CosyVoice3) |
| 音色设计 | [jtydhr88/ComfyUI-VoxCPM](https://github.com/jtydhr88/ComfyUI-VoxCPM) 和 `VoxCPM2`（tts/VoxCPM） |
| 变调 | [comfyui-audio-pitch](https://github.com/Takenoko3333/comfyui-audio-pitch) |
| 声音特效 | 自带的 **ComfyReel Voice Effect** 节点（纯信号处理） |
| 人声和伴奏分离、变速 | 自带的 **ComfyReel Stem Separation** 节点和 [`hdemucs_high_trained.pt`](https://download.pytorch.org/torchaudio/models/hdemucs_high_trained.pt)（audio_separation），以及 **ComfyReel Audio Speed** |
| 录音降噪 | 自带的 **ComfyReel Speech Denoise** 节点和 MossFormer2 SE 48K：[`last_best_checkpoint.pt`](https://huggingface.co/alibabasglab/MossFormer2_SE_48K/resolve/main/last_best_checkpoint.pt) 另存为 `MossFormer2_SE_48K.pt`（speech_enhance） |
| 音效提取 | [ComfyUI-SAM-Audio](https://github.com/ethanfel/ComfyUI-SAM-Audio) |
| 3D 导演的人体和动作捕捉 | `sam_3d_body_dinov3_bf16`（detection）、`rt_detr_v4-x-hgnet_fp32`（diffusion_models） |
| 全景转 3D | `moge_2_vitl_normal_fp16`（geometry_estimation） |
| 语音输入 | `gemma4_e4b_it_fp8_scaled`（text_encoders） |
| 智能剪辑导出、长视频拼接 | 核心节点和自带的 **ComfyReel Timeline Render** 节点 |

`nodes/vendor/mossformer2/` 里的语音降噪网络移植自 [ClearerVoice-Studio](https://github.com/modelscope/ClearerVoice-Studio)（Apache-2.0，见 `nodes/vendor/mossformer2/LICENSE` 和 `nodes/vendor/mossformer2/NOTICE`），只依赖 torch。`nodes/vendor/torchaudio_ports/` 里的 Hybrid Demucs 分离和相位声码器移植自 [torchaudio](https://github.com/pytorch/audio)（MIT 和 BSD-2-Clause，见 `nodes/vendor/torchaudio_ports/LICENSE` 和 `nodes/vendor/torchaudio_ports/NOTICE`），同样只依赖 torch。

推荐的节点包都能用 ComfyUI Manager 安装，并且保持 ComfyUI 自己安装的包原样；`node scripts/check-node-deps.mjs --clean <venv 文件夹> <python>` 会在全新环境里检查这一点，并标出对 ComfyUI 的包的版本锁定和上限、混装的 cv2 或 onnxruntime 发行版，以及运行时的 pip 安装。请安装上面链接的 jtydhr88 分支，原版会改动 ComfyUI 的包：comfyui_controlnet_aux 通过 mediapipe 引入第二个 cv2 发行版，并在运行时 pip 安装 mediapipe 和最新的 protobuf；ComfyUI-KJNodes 会用 opencv-python-headless 覆盖其他包用的 opencv-python；ComfyUI-LTXVideo、ComfyUI-VoxCPM 和 ComfyUI_FL-CosyVoice3 会安装 diffusers，它把 huggingface-hub 从 2.x 降到 1.x（LTXVideo 和 VoxCPM 从不导入它；CosyVoice 分支只在 CosyVoice2 和 CosyVoice-300M 上需要，要用这两个请自己安装 diffusers）。[IndexTTS 2 分支](https://github.com/jtydhr88/ComfyUI-Easy-IndexTTS2)运行在 transformers 5 上，并去掉了原版安装的、会把 protobuf 降到 3.19 的 `descript-audiotools`。comfyui_controlnet_aux 仍然会在 Kokoro 和 CosyVoice 3 需要的 onnxruntime 旁边安装 onnxruntime-gpu；ComfyUI 本身不使用 onnxruntime。

文本节点（编写和改写）、剧本、提示词优化、拉片和看图配乐都是对默认 agent 的单次调用（`POST /comfyreel/bot/complete`），所以需要先打开 agent。

## 其他 ComfyUI 机器

任务可以发到局域网里其他 ComfyUI 机器上跑。在画布里打开 logo 菜单，点 **ComfyUI 实例…**：按地址和端口添加机器（对方用 `--listen` 启动），然后在 **运行在** 里选任务的去处。**自动** 会把每个任务发给装有工作流所需节点和模型文件、排队最短的那台，包括本机。输入文件会上传到跑任务的机器，结果下载到本机的 output 文件夹。指南：[ComfyUI 实例](https://comfyreel.org/zh/guides/comfyui-instances)。

## 自定义工作流

主要功能（文生图、图片编辑、抠图、高清、擦除、多角度、扩图、图层分离、文生 / 图生 / 参考生视频、视频高清、视频主体消除、去字幕、把改好的帧应用到整段（`@video`、`@image`、`@mask`、`@prompt`、`@frames`）、音乐、音效、配音、声音克隆）都可以跑你自己的 ComfyUI 工作流。给要让 ComfyReel 填的节点改标题（`@prompt`、`@size`、`@image`、`@seconds`…），导出 API 格式，在 logo 菜单的 **自定义工作流…** 里上传，点工作流旁边的垃圾桶可以删掉它。生成类功能的工作流会以文件名作为一个额外的模型，出现在图片、视频或音频节点的模型列表里、内置模型旁边；工具类功能的工作流替换这个工具内置的工作流。基于图片编辑、文生图或图生视频的工具（局部重绘、打光、全景、场景预设、角色工作室、主体视角补全、片头标题卡、视频延长等）也会跟着用你给这个功能设的工作流，对话框里列出了每个工具用的是哪个工作流。Agent 可以用 `custom_workflow` 工具替你做标记和安装。指南：[自定义工作流](https://comfyreel.org/zh/guides/custom-workflows)。

## ComfyReel Agent

点底部工具栏的 **ComfyReel Agent**，打开 ComfyReel Agent 设置：开启 MCP 和 agent。默认是关闭的。每个对话可以单独选 agent：

| Agent | 需要什么 |
|---|---|
| Claude Code | PATH 里有 `claude`，已登录 |
| Codex | PATH 里有 `codex`，已登录 |
| Qwen Code | PATH 里有 `qwen`，已配置模型 |
| DeepSeek Harness | PATH 里有 `dsh`，已登录 |
| Hermes | PATH 里有 `hermes`，或者通过 SSH 连到另一台装有 Hermes Agent 的机器（Hermes SSH 主机）；Hermes 配置名决定它用哪个配置运行 |
| 本地 LLM | 任何支持工具调用的 OpenAI 兼容端点（本地 LLM 地址）；需要密钥时在启动 ComfyUI 前设置 `COMFYREEL_LOCAL_LLM_API_KEY` |

MCP 和 agent 的开关、comfy-mcp 命令以及 Hermes SSH 主机可以在运行 ComfyUI 的那台机器上修改。ComfyReel 从不保存凭据。agent 通过 ComfyReel 的 MCP 服务 `POST /comfyreel/mcp?project=<id>` 操作打开的画布，任何本地 MCP 客户端也可以用它：读取画布、添加和连接节点、生成、使用图片和视频工具、写剧本、编辑智能剪辑时间线、分析视频、搭建 3D 导演场景、使用主体库和每个项目的工作区。画布工具由打开着该项目的 ComfyReel 标签页执行，agent 工作时请保持它打开。对话和你自己的技能保存在 `user/__comfyreel/data.db`；内置技能在 `skills/`。

## 手机虚拟相机

在 3D 导演里选中一个相机并打开 Motion：用同一 Wi-Fi 下的手机扫码。手机只和你的 ComfyUI 通信；实时画面通过局域网内的 WebRTC 传到手机，全程走局域网直连。打开 Motion 会在局域网上用 ComfyUI 端口 + 1 启动一个 HTTPS 监听，只提供手机页面和它的 socket，自签名证书保存在 ComfyReel 的系统用户文件夹里；请在防火墙里放行这个端口。

如果那个端口打不开，手机会退回到 ComfyUI 自己的地址：

- ComfyUI 监听局域网时手机才能访问：用 `--listen 0.0.0.0` 启动（需要时加 `--port`），并在防火墙里放行该端口。
- 手机浏览器只在 HTTPS 下开放陀螺仪。加上 `--tls-keyfile key.pem --tls-certfile cert.pem`（自签名证书即可，在手机上接受警告）。在普通 HTTP 下手机仍然可以用摇杆控制相机。

## 开发

`npm run dev` 启动 Vite，并把 `/api`、`/ws` 和 ComfyReel 的路由代理到 `http://127.0.0.1:8188`（用 `COMFY_URL` 覆盖）。`npm run typecheck` 运行 TypeScript。`npm run check` 运行 typecheck、oxlint、带覆盖率阈值的 vitest、文案检查、knip、dependency-cruiser、行宽检查（200 字符）、文件大小检查（每个源文件 500 行）、ruff 和 pytest（把 `PYTHON` 设为 ComfyUI 的 python）；`npm run check:dist` 检查 `dist/` 是否和全新构建一致。可选的 pre-commit 钩子：`git config core.hooksPath .githooks`。

`src/` 按领域划分：`platform/`（`platform/comfy/` 里的 ComfyUI 客户端、i18n、id、LLM、媒体辅助）、`ui/`（只放共享基础组件）、`canvas/`、`nodes/`、`generation/`、`tools/{image,video}/`、`audio/`、`script/`、`storyboard/`、`timeline/`、`opening/`、`director3d/`、`charstudio/`、`direction/`、`agent/`、`skills/`、`library/`、`home/`、`three/`、`fonts/`。逻辑模块放在领域根目录，组件放在它的 `ui/` 文件夹（`timeline/`、`director3d/`、`nodes/` 和 `home/` 保持扁平结构）；文案和样式在对应的 `src/locales/<domain>/` 和 `src/styles/<domain>.css`。`npm run deps` 强制分层：`platform/` 只导入 `platform/`，`src/ui/` 只导入 `ui/` 和 `platform/`，`.ts` 逻辑不导入领域的 `ui/` 文件夹或组件文件。

ComfyUI 节点在 `nodes/`：每个模块末尾有自己的 `NODE_CLASS_MAPPINGS` 和 `NODE_DISPLAY_NAME_MAPPINGS`，`nodes/__init__.py` 会收集包里的所有模块，所以新增节点就是在那里新增一个文件。移植的模型代码在 `nodes/vendor/`。

```
python -m pytest tests -c pyproject.toml
```

### 端到端回放

`npm run e2e` 在 Chrome 里驱动真实的画布，几分钟内把整套功能走一遍，任何机器都能跑：所有任务都发到一个假的 ComfyUI 目标（`tools/fake-comfy/`）。它用录下来的 `object_info` 校验每份工作流，约一秒内按工作流算出的尺寸返回占位的图片、视频、声音和 3D 文件（纯色底，写着工作流类型、尺寸和提示词开头几个词），照常发送排队和进度事件，并记录收到的每份工作流，所以每一步都能核对发出去的内容和画布上的结果。它同时充当 OpenAI 兼容的本地 LLM，文本节点、剧本和 agent 对话也能回放，脚本化的回复在 `e2e/llm/`。

- 它连接 `http://127.0.0.1:8261` 上装有 ComfyReel 的 ComfyUI（`E2E_COMFY_URL`），或者用 `npm run e2e -- --comfy <ComfyUI main.py 路径>` 启动一个只用 CPU 的实例（`PYTHON` 设为它的 python）；Chrome 用调试端口 9361（`E2E_CDP`，没有在监听时会以无头模式启动）。需要 PATH 里有 ffmpeg。
- 运行时会把假目标注册为一个 ComfyUI 实例，在 **运行在** 里选中它，打开 MCP 和使用本地 LLM 的 agent，结束后恢复原设置。请在测试实例上运行。
- 运行前会构建带 source map 的页面，每个源文件执行过和从未执行的函数写在 `e2e/.out/coverage/report.md`。`--no-coverage` 跳过构建，`--workers N` 设置并行标签页数（最多 4），写上 spec 名只跑一部分：`npm run e2e -- --no-coverage video-tools`。
- `npm run fake-comfy -- --port 8262` 单独启动假目标；`GET /fake/log` 列出收到的工作流，`POST /fake/control` 让任务失败或挂起（`{"fail": [{"match": "文字", "message": "..."}], "hold": [...]}`）。

文档站在 `docs-site/`（Mintlify），见其 README。

## 许可证

MIT
