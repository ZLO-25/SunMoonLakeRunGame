# 日月潭環湖馬拉松模擬

在瀏覽器裡跑完 42.195 公里的日月潭環湖馬拉松。路線、坡度、湖岸與建物來自開放地圖與衛星資料，體能會跟著配速、坡度、氣溫和補給變化。

## 怎麼玩

```
 選跑者程度 → 06:30 起跑 → 用強度控制速度 → 補給站拿東西 → 三個關門點 → 完賽成績單
                               │                   │
                               │                   └ 醣、水、鈉、降溫，各要花幾秒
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
| C、拖曳滑鼠 | 切換視角、四處看 |
| 空白鍵 | 暫停 |

手機可以用畫面上的按鈕。跑不順時在首頁把畫質改成「低」。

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
  fetch_data.py            下載開放資料
  build_world.py           → public/data   高程、路線、建物、湖岸
  make_textures.py         → public/tex    柏油、牆、草、葉
  blender/*.py             → public/assets 跑者、樹、文武廟等地標
src/                       遊戲（three.js）
  sim.js  race.js          體能、補給、關門時間、其他跑者（不含繪圖）
  course.js land.js        路線與地面
  terrain/road/forest/water/sky/places/props/crowd   畫面
  game.js hud.js           一場比賽的流程、介面
```

合併到 `main` 後，GitHub Actions 會自動測試、建置並部署到 GitHub Pages（儲存庫的 Settings → Pages → Source 要選 GitHub Actions）。

重建素材：先準備 Python 3.13，安裝 `bpy rasterio pyarrow scipy shapely pyproj networkx scikit-image pillow`，再依上面順序執行 `tools/` 內的程式。

## 哪些是真的，哪些是推估

| 項目 | 依據 |
|---|---|
| 路線順序、06:30 起跑、關門時間 | 2026 日月潭環湖馬拉松報名頁（2026-11-01，第 13 屆） |
| 道路形狀、建物、碼頭、纜車 | OpenStreetMap（經 Overture Maps） |
| 坡度 | Copernicus DEM 與 SRTM，經平滑。模型總爬升約 775 公尺，主辦公布約 948 公尺 |
| 山林與田地的顏色 | Sentinel-2，2025-11-22 |
| **14 個補給站的確切位置** | **推估**。主辦只以圖片公布，這裡依公布的地標均勻安排 |
| 補給站食物 | 基本項目依主辦，茶葉蛋、烤麻糬、冰棒等依跑者心得 |
| 體能數值 | 依運動生理文獻的簡化模型，不能當作醫療或訓練建議 |

沒有使用 Google 地圖或街景的影像。本作品與主辦單位無關。

## 資料授權

- © OpenStreetMap contributors、Overture Maps Foundation，ODbL。`public/data` 內的路線、建物、湖岸是由此衍生的資料庫，同樣以 ODbL 提供。
- Copernicus DEM GLO-30：© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA。
- Contains modified Copernicus Sentinel data 2025。
- SRTM：NASA，公有領域。
- three.js：MIT。
