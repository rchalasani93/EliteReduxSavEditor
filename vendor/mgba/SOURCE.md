# mGBA (WebAssembly build)

These files are the unmodified `dist/` files from the npm package `@thenick775/mgba-wasm` 2.7.1,
a WebAssembly build of [mGBA](https://mgba.io) by Jeffrey Pfau and contributors
([fork source](https://github.com/thenick775/mgba/tree/feature/wasm)).
mGBA is licensed under the Mozilla Public License 2.0 (`LICENSE.txt`). The Play page loads them
only when someone opens it; the ROM and save stay on that person's device.

Update with `npm pack @thenick775/mgba-wasm@<version>` and copy `mgba.js`, `mgba.wasm`,
`mgba.data` and `mgba.wrapper.js` from `package/dist/`.
