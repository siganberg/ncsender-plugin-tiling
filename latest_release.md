## What's Changed

If X0 Y0 is at a corner of your job, the locator holes are now in other places than before. Check in the preview that they are in scrap. A tiling you have already started keeps its holes.

### ✨ New Features
- **Set board size**: draw your own board in the preview and see where the locator holes land on it. Holes that miss the board stop the tiles.
- **X0 Y0 and the machine travel** are drawn where your machine has them now. What tile 1 would cut out of reach is red, and Tiling says how far it runs past, and on which side.
- **Show the steps** plays the whole tiling in the preview: cut, slide, line up, cut. For the next tile, a small picture shows the step you are at.

### 🐛 Bug Fixes
- With X0 or Y0 at an edge of the job, the locator holes on that side were drilled past it, off the board. They now stay on the board, clear of every cut and out of pieces that are already cut loose. If there is no room, Tiling says what to change.
- When the program uses another workspace than the machine is set to, such as G55, Tiling no longer looks for the holes from the wrong zero. It asks you to select that workspace first.

### 🔧 Improvements
- **Material needed** counts from X0 Y0 when that is the corner of the board.
- Drilled points show in the preview.
- For Dowel pins, some jobs with X0 Y0 at a corner now need a longer overlap. Tiling tells you when.
