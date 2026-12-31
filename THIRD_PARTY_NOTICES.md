# Third-party notices

## gcsim

The character, weapon and artifact set kits in `src/app/_kits/` take frame data
(hitmarks and cancel frames) and in-game behaviour from [gcsim](https://github.com/genshinsim/gcsim),
including the Favonius proc rules from its `internal/weapons/common/favonius.go`.
The aura, ICD and reaction rules in `aura.ts`, `icd.ts` and `reactions.ts` in
`src/app/_engine/calc/combat/` are ported from its `pkg/reactable`, `pkg/target/icd.go` and
`internal/template/dendrocore`, the particle rules in `timeline.ts` from
`pkg/core/player/character/energy.go`, and its hitlag rules from
`pkg/core/player/character/hitlag.go`, `pkg/core/combat/attack.go` and `pkg/enemy`. All read at commit
`f9fe5f2da083fcf4f6af957a79c309483349f3ca`.

Copyright (c) 2021 The gcsim contributors

gcsim is licensed under the GNU Affero General Public License, version 3 or later. The full text is
in [LICENSE-AGPL](LICENSE-AGPL). Releases up to v2.47.2 were licensed under the MIT License, whose
notice is kept in [LICENSE-MIT-gcsim](LICENSE-MIT-gcsim).

### Changes

The Go code was not copied. It was rewritten in TypeScript for this project's calculator:

- random chances and crits are replaced by expected values,
- there is one enemy and no positions, so area effects always reach it,
- talent values, most passive values, and each attack's gauge and ICD are read from this project's
  own game data.

Each file that takes something from gcsim says so in its header.

### Combined work

This project is licensed under the GPL-3.0 (see [LICENSE](LICENSE)). Section 13 of the GPL-3.0 and
of the AGPL-3.0 allow combining the two. The AGPL-3.0 parts stay under the AGPL-3.0, and its terms
about use over a network apply to the combination.
