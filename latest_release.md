## What's Changed

First release (beta). Cut a job that is bigger than your machine in tiles.

- Splits the loaded program along X or Y into tiles that each fit the machine travel, with an overlap that both tiles cut so the seams join cleanly.
- A cut that runs into the next tile lifts out at the edge and plunges back in where it re-enters. Arcs inside a tile stay arcs; drilling cycles are drilled once.
- Locator holes line each tile up with the last: **Dowel pins** in the spoilboard, or **Probe the holes** with the 3D probe, which moves and turns the next tile to match how the board actually sits.
- Preview of the tiles, overlaps, holes and machine travel, with zoom and pan.

![Setting up the tiles](https://raw.githubusercontent.com/siganberg/ncsender-plugin-tiling/main/docs/screenshots/setup.png)

![The next tile: slide, find the holes, load](https://raw.githubusercontent.com/siganberg/ncsender-plugin-tiling/main/docs/screenshots/next-tile.png)
