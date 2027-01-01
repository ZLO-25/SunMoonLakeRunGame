# 日月潭環湖路跑模擬

在電腦瀏覽器裡跑日月潭 29 公里環湖路跑，用跑者的眼睛沿路看風景；也可以選全馬 42.195 公里。路線、坡度、湖岸與建物來自開放地圖與衛星資料，體能會跟著配速、坡度、氣溫和補給變化。

## 開始玩

**▶ 直接玩（任何人都能開）：<https://zlo-25.github.io/SunMoonLakeRunGame/>**

請用電腦的 Chrome 或 Edge 開啟，第一次載入約 26 MB。

備用網址（私人，要登入擁有者的 Claude 帳號）：<https://claude.ai/artifact/PG9ef4RKwCLX71Lq18fyEu>

## 怎麼玩

```
 選 29K 或全馬、跑者、程度 → 起跑 → 用強度控制速度 → 補給站拿東西 → 關門點 → 完賽成績單
                                              │                 │
                                              │                 └ 醣、水、鈉、降溫，各要花幾秒
                                              └ 太快：爆發力見底、雙腿提早耗損
                                                吃太少：約 30 公里後撞牆
```

| 按鍵 | 作用 |
|---|---|
| ↑ ↓ | 加減強度 |
| ← → | 左右移動 |
| 1–9、Enter | 補給站拿東西、離開 |
| G | 吃自己帶的能量膠（4 包） |
| Z X | 時間變慢、變快（1、5、12、30 倍） |
| N | 跳到下一個景點（途中自動補給，體力照算） |
| C、拖曳滑鼠 | 切換第一人稱或第三人稱、四處看 |
| V | 頭部晃動多或少（容易暈的人用「少」） |
| H | 收起介面，只看風景 |
| 空白鍵 | 暫停 |
| Esc、右上角「回首頁」 | 選單、回首頁（進度會留著，首頁按「接著跑」） |
| ?、右上角「操作說明」 | 比賽中隨時再看怎麼操作 |
| K、右上角「跑步教室」 | 暫停，看現在這件事的原理 |
| B、右上角「外掛」 | 配速 4:00 到 0:10、不會累、不關門、傳送、換時刻與天氣 |

一開始是第一人稱、真實速度。幾秒不動滑鼠，儀表就會退到一旁，只留一行配速；動一下滑鼠就回來。

用手機也能玩：「站上起跑線」固定在畫面下方，起跑後只留風景和右上角兩顆按鈕：「打開面板／收起面板」切換資訊，「選單」裡有跑步教室、操作說明、外掛和回首頁。點一下畫面也能切換，拖曳只會轉頭。切到別的 App 再回來會暫停，按畫面中間的「繼續跑」。風景和流暢度仍以電腦最好。

以電腦為主，有獨立顯示卡時建議用「高」畫質。跑不順時遊戲會自動減輕畫面，也可以在首頁把畫質調低。

## 跑步教室

21 堂課，讓你知道跑步時身體裡在發生什麼。16 堂會在比賽中跳出來，5 堂講賽前和賽後。

```
跑到對的時候 → 左上角跳出一句話 → 按 K 暫停 → 你現在的數字、為什麼、怎麼做、圖、來源 → 繼續跑
（上坡、喝水、      （15 秒自己消失）
 心率往上飄…）
```

- 首頁和暫停選單也能打開全部課程，完賽成績單會連到這場用得上的那幾堂。
- 不想被打擾，在跑步教室裡把「教練提示」關掉。
- 數字都來自論文或學會聲明，來源列在每一堂下面。這是教學，不是醫療建議。

## 坡度資料從哪來

```
衛星高程（Copernicus、SRTM）──┐
                              ├─→ 校正 ─→ 平滑 ─→ 29K 爬升約 614 公尺（官方約 615）
兩支參賽影片裡手錶的海拔讀數 ─┘                    全馬約 918 公尺（官方約 948）
```

下方大圖每 100 公尺一格，越紅上坡越陡、越藍下坡越陡。滑鼠移上去看海拔與坡度；開外掛後點一下就傳送過去。
房屋位置取自地圖，外觀與招牌是照台灣街屋的樣子做的，不是實際店家。

## 執行

```bash
npm install
npm run dev      # 開發
npm test         # 體能模型與路線測試
npm run build    # 輸出到 dist/，可放在任何靜態網站
npm run build:text  # 輸出到 dist-text/，給不接受 .bin、.glb 檔的網站
```

## 程式怎麼分工

```
tools/                     事前準備（Python）
  fetch_data.py            下載開放資料、掃描植物與材質、人體與動作資料
  build_world.py           → public/data   高程、路線、建物、湖岸
  make_textures.py         → public/tex    屋瓦
  scan_textures.py         → public/tex    實拍的柏油、落葉、草地、牆、樹皮
  blender/foliage.py       → public/tex    用掃描植物拍出的枝葉
  blender/trees.py         → public/assets 樹、芒草、蕨類
  people_light.py          → public/assets 跑者身上的陰影、衣服下的皮膚
  blender/landmarks.py     → public/assets 文武廟等地標
  mh.py people.py          → public/assets 8 位跑者、衣服與跑姿
src/                       遊戲（three.js）
  sim.js  race.js          體能、補給、關門時間、其他跑者（不含繪圖）
  course.js land.js        路線與地面
  roadside.js              每一段路的護欄、山壁、標線、視野
  town.js side.js          聚落的街屋、招牌、機車，小巷與空地
  raceday.js               比賽日才有的：路邊車輛、路面大字、斑馬線、三角錐
  eye.js                   自動曝光與最後的色調
  terrain/road/forest/water/sky/places/props/crowd   畫面
  coach.js figure.js       跑步教室：課程內容與出現時機、課程裡的圖
  game.js hud.js           一場比賽的流程、介面
```

合併到 `main` 後，GitHub Actions 會自動測試、建置並部署到 GitHub Pages（儲存庫的 Settings → Pages → Source 要選 GitHub Actions）。

重建素材：先準備 Python 3.13，安裝 `bpy rasterio pyarrow scipy shapely pyproj networkx scikit-image pillow`，再依上面順序執行 `tools/` 內的程式。

## 哪些是真的，哪些是推估

| 項目 | 依據 |
|---|---|
| 路線順序、起跑（全馬 06:30、29K 06:35）、關門時間 | 2026 日月潭環湖馬拉松報名頁（2026-11-01，第 13 屆） |
| 道路形狀、建物、碼頭、纜車 | OpenStreetMap（經 Overture Maps） |
| 29K 終點關門 11:05 | 由起跑時間加限時 4 小時 30 分算出，主辦沒有直接寫 |
| 29K 長度 | 模型量得 28.57 公里 |
| 坡度 | Copernicus DEM 與 SRTM，用參賽影片的手錶海拔校正。全馬總爬升約 918 公尺（主辦約 948），29K 約 614 公尺（主辦約 615） |
| 山林與田地的顏色 | Sentinel-2，2025-11-22 |
| **14 個補給站的確切位置** | **推估**。主辦只以圖片公布，這裡依公布的地標均勻安排 |
| 補給站食物 | 基本項目依主辦，茶葉蛋、烤麻糬、冰棒等依跑者心得 |
| 體能數值 | 依運動生理文獻的簡化模型，不能當作醫療或訓練建議 |

護欄、山壁、標線與隧道花紋，是看過沿路 27 個地點的 Google 街景後，自己寫筆記、自己重做的；作品裡沒有任何 Google 影像。比賽日的車輛、路面大字與三角錐，依 `scenery-log.csv`（兩支跑者影片的文字紀錄）加入。本作品與主辦單位無關。

## 資料授權

- © OpenStreetMap contributors、Overture Maps Foundation，ODbL。`public/data` 內的路線、建物、湖岸是由此衍生的資料庫，同樣以 ODbL 提供。
- Copernicus DEM GLO-30：© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA。
- Contains modified Copernicus Sentinel data 2025。
- SRTM：NASA，公有領域。
- 人體、臉、皮膚、頭髮、衣服：MakeHuman，CC0（經 npm `ara3d-data`）。
- 跑步與走路動作：The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.（經 npm `ara3d`，MIT）
- 植物、柏油、地面、牆面與樹皮掃描：Poly Haven，CC0。
- three.js：MIT。
