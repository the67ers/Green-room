import {tactics} from './tactics.mjs';

const originals = [
  {
    "id": "two-rook-ladder",
    "title": "Two-rook ladder",
    "fen": "1R6/8/k2P2p1/6P1/3pP3/3K1P2/2R5/8 w - - 0 47",
    "goal": 1,
    "hint": "One rook already controls the b-file. Use the other to check the king on the neighboring file.",
    "explanation": "Ra2# checks along the a-file. The rook on b8 covers every escape onto the b-file.",
    "lines": [
      [
        "c2a2"
      ]
    ]
  },
  {
    "id": "a-crowded-back-rank",
    "title": "A crowded back rank",
    "fen": "r3k1nr/p4pbp/2ppp1p1/1p3PP1/1nP5/P7/3PNPP1/R1BQKB1R b KQkq c3 0 11",
    "goal": 1,
    "hint": "White’s own pieces crowd the king. Look for a knight check that a defender cannot block.",
    "explanation": "Nd3# attacks e1. The king is boxed in, and no white piece can capture the knight.",
    "lines": [
      [
        "b4d3"
      ]
    ]
  },
  {
    "id": "a-guarded-landing",
    "title": "A guarded landing",
    "fen": "r2qk1nr/1ppb1p1p/2n1p3/p2p2N1/2P1P1P1/b4Q2/PP1P1P1P/R1B1KB1R w KQkq - 0 8",
    "goal": 1,
    "hint": "The knight on g5 guards a pawn beside the black king. Can the queen land there with check?",
    "explanation": "Qxf7# works because the knight protects f7. The king cannot capture the queen or slip away.",
    "lines": [
      [
        "f3f7"
      ]
    ]
  },
  {
    "id": "follow-the-king",
    "title": "Follow the king",
    "fen": "b5n1/2B1pk2/5b2/8/5pK1/3Br3/2R5/8 b - - 2 47",
    "goal": 2,
    "hint": "Start with a knight check. Watch which file the white king chooses before moving your rook.",
    "explanation": "Nh6+ forces the king onto the h-file or the f-file. The rook on e3 slides onto that same file for mate.",
    "lines": [
      [
        "g8h6",
        "g4h5",
        "e3h3"
      ],
      [
        "g8h6",
        "g4f4",
        "e3f3"
      ]
    ]
  },
  {
    "id": "the-clearing-pawn",
    "title": "The clearing pawn",
    "fen": "rn2kb2/p5rp/b4P2/Pp1Q1pB1/8/5NPP/1p2PR2/1R2KB2 w - - 1 22",
    "goal": 2,
    "hint": "The white pawn on f6 can give check and open the g5 bishop’s long diagonal in one move.",
    "explanation": "After f7+ Rxf7, the bishop on g5 protects d8. The queen lands there with mate.",
    "lines": [
      [
        "f6f7",
        "g7f7",
        "d5d8"
      ]
    ]
  },
  {
    "id": "entry-on-the-second",
    "title": "Entry on the second",
    "fen": "rnb1kbr1/p1p2n2/1p2p2p/8/4p3/N1N5/PPPPK1PP/1RB3qR b q - 5 15",
    "goal": 1,
    "hint": "Look down the g-file. A capture on the second rank lets the rook attack the king sideways.",
    "explanation": "Rxg2# puts the rook on the same rank as the king. Black’s queen on g1 protects the invading rook.",
    "lines": [
      [
        "g8g2"
      ]
    ]
  },
  {
    "id": "promotion-choice",
    "title": "Promotion choice",
    "fen": "4k3/2P2p1n/3P2p1/2B3p1/4b1P1/8/8/5K2 w - - 3 50",
    "goal": 1,
    "hint": "Consider all four promotions. Which piece covers both the eighth rank and d7?",
    "explanation": "c8=Q# attacks along the eighth rank and covers d7 diagonally. A rook promotion would leave d7 available.",
    "lines": [
      [
        "c7c8q"
      ]
    ]
  },
  {
    "id": "the-long-diagonal",
    "title": "The long diagonal",
    "fen": "1n6/2k5/3b1nPp/Pb3P2/1r6/7K/8/8 b - - 4 53",
    "goal": 1,
    "hint": "Which black bishop can check the king along the f1–h3 diagonal?",
    "explanation": "Bf1# checks along f1–g2–h3. The king is caught against the h-file with its escape squares covered.",
    "lines": [
      [
        "b5f1"
      ]
    ]
  },
  {
    "id": "the-edge-of-the-board",
    "title": "The edge of the board",
    "fen": "2Q5/8/1k2P3/8/4P2N/4PK2/3p3p/R7 w - - 5 53",
    "goal": 2,
    "hint": "Use the rook to force the king to the a-file. The queen’s finish depends on where the king lands.",
    "explanation": "Rb1+ sends the king to a7 or a5. Against Ka7, play Qb7#. Against Ka5, play Qa8#.",
    "lines": [
      [
        "a1b1",
        "b6a7",
        "c8b7"
      ],
      [
        "a1b1",
        "b6a5",
        "c8a8"
      ]
    ]
  },
  {
    "id": "knight-and-bishop-relay",
    "title": "Knight and bishop relay",
    "fen": "r3kb1r/pp1bp1p1/5p1n/q1p3Q1/1nNP4/3P4/P3PPPP/RN2KBR1 b Qkq - 1 11",
    "goal": 2,
    "hint": "A knight capture can force the king onto d1. Then look for a bishop check on a fresh diagonal.",
    "explanation": "Nxd3+ forces Kd1. Ba4# checks along a4–b3–c2–d1 while the knight cuts off e1.",
    "lines": [
      [
        "b4d3",
        "e1d1",
        "d7a4"
      ]
    ]
  },
  {
    "id": "a-bishop-steps-back",
    "title": "A bishop steps back",
    "fen": "2bqkbB1/r2np2p/p1Qp1pP1/1p6/P2pPP2/8/1P4PN/RNB1K2R w KQ - 2 15",
    "goal": 1,
    "hint": "A bishop on the eighth rank can retreat with check. Look for the square guarded by the g6 pawn.",
    "explanation": "Bf7# puts the bishop next to the king on a protected square. The pawn on g6 prevents Kxf7.",
    "lines": [
      [
        "g8f7"
      ]
    ]
  },
  {
    "id": "the-open-diagonal",
    "title": "The open diagonal",
    "fen": "r2qkbnr/pp3ppp/n1ppp3/8/8/2N2P1P/PPPPP2P/1RBQKB1R b Kkq - 0 7",
    "goal": 1,
    "hint": "White’s f-pawn has left f2. Trace the diagonal leading from h4 to e1.",
    "explanation": "Qh4# checks through g3 and f2. White has no piece that can block the diagonal in time.",
    "lines": [
      [
        "d8h4"
      ]
    ]
  },
  {
    "id": "cut-off-the-seventh",
    "title": "Cut off the seventh",
    "fen": "2kn4/2p5/8/2NP4/3P4/R4P1p/PK5P/8 w - - 5 50",
    "goal": 1,
    "hint": "The knight on c5 covers b7 and d7. Which rook move takes away the entire eighth rank?",
    "explanation": "Ra8# checks the king on c8. The knight guards both diagonal exits and Black’s own pawn occupies c7.",
    "lines": [
      [
        "a3a8"
      ]
    ]
  },
  {
    "id": "a-pawn-takes-the-lead",
    "title": "A pawn takes the lead",
    "fen": "r3k3/2B5/4p3/3p2Q1/Pp1P2np/5p2/3n4/6K1 b q - 5 36",
    "goal": 2,
    "hint": "Find a pawn check that leaves the same promotion available after either king move.",
    "explanation": "f2+ sends the king to g2 or h1. In both lines, promoting on f1 to a queen delivers mate.",
    "lines": [
      [
        "f3f2",
        "g1g2",
        "f2f1q"
      ],
      [
        "f3f2",
        "g1h1",
        "f2f1q"
      ]
    ]
  },
  {
    "id": "draw-the-king-forward",
    "title": "Draw the king forward",
    "fen": "rnbqkbnr/1pp1ppp1/p7/7Q/2B1p3/P6P/RPPP1PP1/1NB1K1NR w Kkq - 0 7",
    "goal": 2,
    "hint": "The bishop on c4 and queen on h5 both see f7. Lead with the bishop.",
    "explanation": "Bxf7+ forces Kd7. Qd5# checks along the d-file, and the bishop cuts off the retreat to e8.",
    "lines": [
      [
        "c4f7",
        "e8d7",
        "h5d5"
      ]
    ]
  },
  {
    "id": "a-pawn-in-the-center",
    "title": "A pawn in the center",
    "fen": "rnb1k2r/p2p1ppp/8/1p1ppn2/Pb4P1/1P1K3P/2P1PP2/2RQ1BNR b kq - 2 12",
    "goal": 1,
    "hint": "Look for a pawn push that attacks the white king on d3. Check who guards its landing square.",
    "explanation": "e4# attacks d3. Black’s d5 pawn guards e4, so the king cannot capture the checking pawn.",
    "lines": [
      [
        "e5e4"
      ]
    ]
  },
  {
    "id": "uncover-the-bishop",
    "title": "Uncover the bishop",
    "fen": "1r1q1bnr/1b2pp1p/p5p1/2pp2N1/P3Pk2/1PP5/3PB1PP/RNB1K1R1 w Q - 0 16",
    "goal": 1,
    "hint": "Trace the diagonal from c1 to f4. Which white pawn can move out of the bishop’s way?",
    "explanation": "d4# uncovers the bishop on c1. The bishop gives check while the pawn on d4 takes away e5.",
    "lines": [
      [
        "d2d4"
      ]
    ]
  },
  {
    "id": "jump-through-the-net",
    "title": "Jump through the net",
    "fen": "8/5nBp/1pp5/5p2/1P3np1/3k2pP/R3b3/4K3 b - - 5 43",
    "goal": 1,
    "hint": "Two black knights are near the king. Look for the one that can reach g2.",
    "explanation": "Ng2# attacks e1. The bishop on e2 and king on d3 help take away the white king’s escape squares.",
    "lines": [
      [
        "f4g2"
      ]
    ]
  },
  {
    "id": "one-finish-two-replies",
    "title": "One finish, two replies",
    "fen": "6k1/5N1p/P1p2P2/1pPR4/5P1P/8/4p2K/1r6 w - - 2 49",
    "goal": 2,
    "hint": "A knight check can drive the king left or right on the eighth rank. Keep the rook ready.",
    "explanation": "Nh6+ forces Kh8 or Kf8. Rd8# answers both king moves because the rook controls the whole rank.",
    "lines": [
      [
        "f7h6",
        "g8h8",
        "d5d8"
      ],
      [
        "f7h6",
        "g8f8",
        "d5d8"
      ]
    ]
  },
  {
    "id": "two-king-exits",
    "title": "Two king exits",
    "fen": "r1b1kr2/p1p5/n2q2pp/3p4/1B4PP/PP1p1P2/3P4/RN2K1Nn b q - 1 18",
    "goal": 2,
    "hint": "Find a queen check along the g3–e1 diagonal. Then follow the king to the first rank.",
    "explanation": "Qg3+ gives the king two choices. Kf1 allows Qf2#, while Kd1 allows Qxg1# along the first rank.",
    "lines": [
      [
        "d6g3",
        "e1f1",
        "g3f2"
      ],
      [
        "d6g3",
        "e1d1",
        "g3g1"
      ]
    ]
  }
];

export const positions = [
  ...originals.map(p=>({...p,difficulty:p.goal===1?'Beginner':'Intermediate'})),
  ...tactics,
];
