# Tiling Plugin for ncSender

Tiling cuts a job that is bigger than your machine in pieces. The program is split into tiles that each fit the machine travel. Between tiles you slide the board along, and two alignment holes line the next tile up with the last one.

![Setting up the tiles](docs/screenshots/setup.png)

## Usage

1. Load the program for the whole job, with X0 Y0 where it expects them and Z0 on top of the board.
2. Open **Tiling** and enter the size of your board. Measure its thickness and enter it too. Tiling splits along the direction that is too long for your machine, X or Y. Set the overlap and the max tile length. The preview shows the tiles, the overlap between them and the alignment holes.
3. Choose what to align the tiles with:
   - **Dowel pins**: tile 1 drills two pin holes through the board into the spoilboard. Each tile drills two more at its end. Lift the board and slide it, put dowel pins in the pin holes (the two left holes in the spoilboard, or the two front ones when you split along Y), and lower the board so its holes drop onto them.
   - **3D probe**: each tile drills two holes at its end. After sliding the board, the 3D probe finds them, and the next tile is moved and turned to match how the board actually sits.
   - **Router bit**: no probe and no spoilboard holes. Each tile drills two holes at its end with its last bit, exactly that bit's size. After sliding the board, stop the spindle and jog the same bit down into each hole, then press **Bit is in**. The next tile is moved and turned to match, as with the probe. A fence or dog holes help keep the board straight as it slides.
4. Press **Load tile 1**. Set X0 Y0 and Z0 as for the original program, and run it.
5. Open **Tiling** again. Slide the board by the distance shown, put it on the pins, probe the two holes or put the bit in them, then press **Load tile 2**. Don't change X0 Y0 between tiles. Repeat to the last tile.

![The next tile: slide, find the holes, load](docs/screenshots/next-tile.png)

**Overlap** is cut by both tiles on either side of a seam, so the two halves join cleanly.

**Hole center to front, back edge** is how far the middle of each alignment hole is from the edge of your board (**left, right edge** when you split along Y). Set the first box and the second one follows. Change the second to make that side different, for example to stay clear of a clamp, and empty it to make them the same again. The holes must be in scrap: check in the preview where they are. Without a board size, or where the board's edge is not known, they go that far from the cut instead. A distance too small for the bit or the hole is raised to the least that leaves 3 mm of wood.

**X0 Y0** tells Tiling where the job is on the board. At a corner of the job, or outside it, it is the corner of the board, and there is nothing to set. With X0 Y0 in the middle of the job, Tiling asks how far it is from the left and front edge of the board. Until you tell it, the job is drawn at the front left corner, so what is left over stays in one piece, and the holes go beside the cut. This changes the preview and the holes only: on the machine the cut goes where you set X0 Y0.

When a hole can't go where you asked:

- **Little scrap beside the cut**: it goes in the middle of that scrap, and Tiling tells you how far from the edge that is.
- **The cut reaches the board's edge at a seam**: the tiles are made longer and the last one shorter, when that puts the seams where there is scrap outside the cut.
- **No room in the scrap outside the cut**: it goes inside the job, at least 3 mm clear of every cut and not in a piece that is already cut loose. Tiling tells you, so you can check that it is in scrap. To keep the holes beside the job, use a wider board, or make the program with X0 Y0 in the middle of the job.
- **The machine can't reach the board's edge**: it goes beside the cut.

The preview shows the job even when the tiles can't be made, and the message at the bottom says why. If you split along the wrong direction, a button there changes it.

Tiling stops you when a hole would miss the board or the cut is far too big for it, and points it out when the holes are well inside the board.

The preview marks X0 Y0. Once the machine is homed, the dashed box is what it can reach with X0 Y0 as it is set now. What would be cut outside it is red, and Tiling says how far it runs past, and on which side. Tiling doesn't change X0 Y0. A program that sets its own workspace, such as G55, is measured from there, so select that workspace in ncSender first.

**Show steps** plays your tiling in the preview, step by step: each tile cut, the board slid, and the holes put on the pins, probed or found with the bit. It moves nothing on the machine. When you open Tiling again for the next tile, a small picture shows the step you are at.

![Show steps: tile 2 is cut](docs/screenshots/steps.png)

## Good to know

- The alignment holes are drilled by the bit each tile ends with, right after its last cut. A hole wider than the bit is bored with a helix, in rings when it is much wider. End the program with a straight bit that cuts in every tile: a V-bit, a chamfer bit or a thread mill can't drill them and is refused, a drill can't widen a hole and a surfacing bit can't plunge.
- Holes for the probe and for the bit are 6 mm deep, or as deep as a thinner board. Holes for dowel pins go through the board and **Depth into spoilboard** (10 mm or 3/8 in by default) further. The pins must stay below the top of the board, or the bit can hit them.
- **Board thickness** starts at the program's deepest cut, for each program. Measure the board and set it: a pocket or engraving is not as deep as the board, and the pin holes would stop short of the spoilboard.
- Aligning with the router bit needs a bit of 3 mm or more. No position is taken while ncSender reports the spindle running. It can't see a router switched by hand: switch it off yourself first.
- If much of the cutting is well above Z0 and nothing goes more than 1.5 mm below it, Tiling asks whether Z0 is on top of the board. With Z0 on the spoilboard the tiles would come out wrong.
- A cut that crosses into the next tile lifts out at the edge, and plunges back in where it comes back.
- Drilling cycles are drilled once, by the tile the hole is in.
- A tool a tile doesn't use is not changed to in that tile.
- Programs with macros, relative moves, cutter compensation, inverse time feed, several workspaces, a rotary axis or moves Tiling doesn't know are refused.
- Closing ncSender between tiles is fine. If the original program is not in File Manager, load it again and Tiling continues where you left off.

## License

Dual license (GPL-3.0 + Commercial). See [LICENSE](LICENSE), or contact support@franciscreation.com for commercial licensing.
