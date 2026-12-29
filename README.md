# Tiling Plugin for ncSender

Tiling cuts a job that is bigger than your machine in pieces. The program is split into tiles that each fit the machine travel. Between tiles you slide the board along, and two locator holes line the next tile up with the last one.

![Setting up the tiles](docs/screenshots/setup.png)

## Usage

1. Load the program for the whole job, with X0 Y0 where it expects them and Z0 on top of the material.
2. Open **Tiling**. Choose the direction to split along (X or Y), the overlap and the longest tile. The preview shows the tiles, the overlap between them and the locator holes.
3. Choose the locators:
   - **Dowel pins**: tile 1 drills two pin holes through the board into the spoilboard. Each tile drills two more at its end. After sliding the board, put dowel pins in the pin holes and lower the board so its holes drop onto them.
   - **Probe the holes**: each tile drills two holes in the waste at its end. After sliding the board, the 3D probe finds them, and the next tile is moved and turned to match how the board actually sits.
   - **Bit in the hole**: no probe and no spoilboard holes. Each tile plunges two holes in the waste at its end with the bit it ends with, the holes exactly that bit's size. After sliding the board, stop the spindle and jog the same bit down into each hole, then press **Bit is in**. The next tile is moved and turned to match, as with the probe. A fence or dog holes help keep the board straight as it slides.
4. Press **Make tiles**. Tile 1 is loaded. Run it.
5. Open **Tiling** again. Slide the board by the distance shown, seat it on the pins, probe the two holes or put the bit in them, then press **Load tile 2**. Repeat to the last tile.

![The next tile: slide, find the holes, load](docs/screenshots/next-tile.png)

**Overlap** is cut by both tiles on either side of a seam, so the two halves join cleanly. **Waste margin** is the strip of material kept beside the design for the locator holes. The material needs to be that much wider on both sides. The strip must be scrap: the holes are drilled in the middle of it. If the piece you are making is wider than what the program cuts, cut it from a wider board and put its outline in the same program, so the margin is measured from the outline.

When X0 or Y0 is at an edge of the job, it is taken as the edge of the board, and no hole is drilled past it. The holes on that side go between the edge and the job when there is room, else inside the job: at least 3 mm clear of every cut, and not in a piece that is already cut loose. Check in the preview that they are in scrap: a bigger waste margin moves them further in. To keep the holes beside the job, make the program with X0 Y0 in the middle of it and use a wider board.

The program doesn't say how big the board is, so the preview shows the cut with its waste margin. Press **Set board size** to see your board and where the locator holes land on it. With X0 Y0 at a corner of the job, that is the corner of the board. Else the cut is drawn at the board's front left corner, so what is left over stays in one piece: if you put it elsewhere, set the space left of it and in front of it. This only changes the preview and its checks: on the machine the cut goes where you set X0 Y0, and the panel says where that is on the board. Tiling stops you when a hole would miss the board as drawn or the cut is far too long for it, and points it out when the holes are well inside the board.

The preview marks X0 Y0. Once the machine is homed, the dashed box is what it can reach with X0 Y0 as it is set now. What would be cut outside it is red, and Tiling says how far it runs past, and on which side. Tiling doesn't change X0 Y0. A program that sets its own workspace, such as G55, is measured from there, so select that workspace in ncSender first.

**Show the steps** plays your tiling in the preview, step by step: each tile cut, the board slid, and the holes put on the pins, probed or found with the bit. It moves nothing on the machine. When you open Tiling again for the next tile, a small picture shows the step you are at.

![Show the steps: tile 2 is cut](docs/screenshots/steps.png)

## Good to know

- The locator holes are drilled by the bit each tile ends with, right after its last cut. A hole wider than the bit is bored with a helix, in rings when it is much wider. End the program with a straight bit: a V-bit, a chamfer bit or a thread mill can't drill them and is refused, a drill can't widen a hole and a surfacing bit can't plunge.
- Holes for the probe and for the bit are 6 mm deep, or as deep as a thinner board. Holes for dowel pins go through the board and **Pin depth** (10 mm or 3/8 in by default) into the spoilboard. The pins must not stand out of the top of the board, or the bit can hit them.
- **Material thickness** starts at the program's deepest cut, for each program. Measure the board and set it: a pocket or engraving is not as deep as the board, and the pin holes would stop short of the spoilboard.
- Bit in the hole needs a bit of 3 mm or more. No position is taken while ncSender reports the spindle running. It can't see a router switched by hand: switch it off yourself first.
- If much of the cutting is well above Z0 and nothing goes more than 1.5 mm below it, Tiling asks whether Z0 is on top of the material. With Z0 on the spoilboard the tiles would come out wrong.
- A cut that crosses into the next tile lifts out at the edge, and plunges back in where it comes back.
- Drilling cycles are drilled once, by the tile the hole is in.
- A tool a tile doesn't use is not changed to in that tile.
- Programs with macros, relative moves, cutter compensation, inverse time feed, several workspaces, a rotary axis or moves Tiling doesn't know are refused.
- Closing ncSender between tiles is fine. If the original program is not in File Manager, load it again and Tiling continues where you left off.

## License

Dual license (GPL-3.0 + Commercial). See [LICENSE](LICENSE), or contact support@franciscreation.com for commercial licensing.
