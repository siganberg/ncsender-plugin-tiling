# Tiling Plugin for ncSender

Tiling cuts a job that is bigger than your machine in pieces. The program is split into tiles that each fit the machine travel. Between tiles you slide the board along, and two locator holes line the next tile up with the last one.

![Setting up the tiles](docs/screenshots/setup.png)

## Usage

1. Load the program for the whole job, with X0 Y0 where it expects them and Z0 on top of the material.
2. Open **Tiling**. Choose the direction to split along (X or Y), the overlap and the longest tile. The preview shows the tiles, the overlap between them and the locator holes.
3. Choose the locators:
   - **Dowel pins**: tile 1 drills two pin holes through the board into the spoilboard. Each tile drills two more at its end. After sliding the board, put dowel pins in the pin holes and lower the board so its holes drop onto them.
   - **Probe the holes**: each tile drills two holes in the waste at its end. After sliding the board, the 3D probe finds them, and the next tile is moved and turned to match how the board actually sits.
4. Press **Make tiles**. Tile 1 is loaded. Run it.
5. Open **Tiling** again. Slide the board by the distance shown, seat it on the pins or probe the two holes, then press **Load tile 2**. Repeat to the last tile.

![The next tile: slide, find the holes, load](docs/screenshots/next-tile.png)

**Overlap** is cut by both tiles on either side of a seam, so the two halves join cleanly. **Waste margin** is the strip of material kept beside the design for the locator holes. The material needs to be that much wider on both sides.

## Good to know

- The locator holes are drilled by the last bit of each tile, right after its last cut. A hole wider than the bit is bored with a helix.
- Holes for the probe are 6 mm deep. Holes for dowel pins go 3 mm into the spoilboard.
- A cut that crosses into the next tile lifts out at the edge, and plunges back in where it comes back.
- Drilling cycles are drilled once, by the tile the hole is in.
- A tool a tile doesn't use is not changed to in that tile.
- Programs with macros, relative moves, cutter compensation, several workspaces or a rotary axis are refused.
- Closing ncSender between tiles is fine. If the original program is not in File Manager, load it again and Tiling continues where you left off.

## License

Dual license (GPL-3.0 + Commercial). See [LICENSE](LICENSE), or contact support@franciscreation.com for commercial licensing.
