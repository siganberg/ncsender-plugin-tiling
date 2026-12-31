## What's Changed

Setup is simpler and says things in plainer words. A tiling you have already started keeps its holes.

### ✨ New Features
- **Your board first**: enter the board size and thickness at the top of the page. The alignment holes go near the board's edges, at the distance you set in **Hole center to board edge**.
- With X0 Y0 at a corner of the job, Tiling takes it as the corner of the board. Only when it is somewhere else does Tiling ask where it is.

### 🐛 Bug Fixes
- The preview went empty when the tiles could not be made. It now always shows the job, with the reason at the bottom.
- A hole could go inside the job although there was scrap beside it. Tiling now moves the seams to where the scrap is, when the tiles can be made that way.
- With the 3D probe in an inch setup, the depth into the hole was shown in mm.

### 🔧 Improvements
- Tiling opens on the direction that is too long for your machine, and tells you when you pick the wrong one.
- For the next tile, the steps now say to clamp the board, to leave X0 Y0 as it is, which holes the dowel pins go in, and to change the probe for the bit.
- New names: **Align tiles with** Dowel pins, 3D probe or Router bit (was Locators), **Hole center to board edge** (was Waste margin, and is half of it), **Depth into spoilboard** (was Pin depth), **Max tile length** (was Longest tile) and **Load tile 1** (was Make tiles).
