## What's Changed

If you use v0.1.0, please update before you cut another tile: it could make unsafe moves, listed under Bug Fixes.

### ✨ New Features
- **Bit in the hole**: line up the next tile without a 3D probe or dowel pins. Each tile drills two holes the size of its own bit; after you slide the board, you jog that same bit into each one and press **Bit is in**.
- **Pin depth** for Dowel pins: how far the pin holes go into the spoilboard, 10 mm (3/8 in) by default. It was always 3 mm.

### 🐛 Bug Fixes
- After a tool change, the bit could plunge where the tool changer left it. It now goes to the start of the cut first.
- A cut that ran into the next tile could leave the bit down in the material when the spindle stopped or the tool changed. It now lifts at the edge of the tile.
- In a tile with nothing to cut, the locator holes were drilled after the spindle had stopped.
- Units, workspace or spindle speed set in a tool's section were lost in tiles that leave that section out.
- Locator holes and re-entries could be cut at another bit's feed, or at a travel feed.
- With the tool number on a line of its own, a tile could cut with the wrong tool.
- Locator holes much wider than the bit left a post standing in the middle.
- With several bits, locator holes could come out the wrong size.
- Large arcs in inch programs could be measured up to 2 inches short.
- On a turned board, some half circles were rejected by the controller.
- A pause or program end on the same line as a move came before the move.

### 🔧 Improvements
- Bits that can't drill the locator holes, such as V-bits, are refused with the reason.
- Material thickness is kept for one program only, and Tiling tells you when it still has to be measured.
- Tiling asks where Z0 is when a program looks to be zeroed on the spoilboard.
- When the two holes don't fit, both are found again, so an old position is never used.
- Programs with G codes Tiling doesn't know are refused instead of misread.
- Clearer messages when the machine is in alarm, not homed or busy.
