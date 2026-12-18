import type { FeedItem } from '../types/scholar';

export const DEMO_FEED_ITEMS: FeedItem[] = [
  // 1. Clean Energy & Batteries (Peer-Reviewed) — kinetic_hook, problem_vs_solution, concept_svg, animated_chart, takeaway_limits
  {
    paper: {
      id: '10-1038-s41560-026-01942',
      doi: '10.1038/s41560-026-01942',
      title: 'Halide-Doped Garnet Solid Electrolytes Eliminating Lithium Dendrites at 12 mA/cm²',
      authors: ['Dr. Priya Nair', 'Lukas Lindqvist', 'Prof. Jian-Wei Chen'],
      year: 2026,
      publishedAt: '2026-01-28',
      venue: 'Nature Energy',
      isPreprint: false,
      openAccessLicense: 'CC-BY-4.0',
      domain: 'Clean Energy & Batteries',
      field: 'Electrochemical Energy Storage',
      topics: ['Solid-State Batteries', 'LLZO Garnet', 'Lithium Dendrites', 'Fast Charging'],
      citations: 112,
      trendScore: 98.1,
      sourceUrl: 'https://doi.org/10.1038/s41560-026-01942',
      pdfUrl: 'https://doi.org/10.1038/s41560-026-01942',
      status: 'published',
    },
    reel: {
      id: '10-1038-s41560-026-01942',
      paperId: '10-1038-s41560-026-01942',
      title: 'Halide-Doped Garnet Solid Electrolytes Eliminating Lithium Dendrites at 12 mA/cm²',
      hookLine:
        'Solid-state batteries crack under fast charging because lithium needles wedge through grain boundaries. A 4% halide skin seals them shut.',
      totalDurationSec: 225,
      chapters: [
        { id: 'c1', label: '01. Hook', startSec: 0, endSec: 40 },
        { id: 'c2', label: '02. Gap', startSec: 40, endSec: 85 },
        { id: 'c3', label: '03. Method', startSec: 85, endSec: 135 },
        { id: 'c4', label: '04. Results', startSec: 135, endSec: 185 },
        { id: 'c5', label: '05. Limits', startSec: 185, endSec: 225 },
      ],
      scenes: [
        {
          id: 's1',
          chapterLabel: '01. Hook',
          durationSec: 40,
          visualType: 'kinetic_hook',
          headline: '12.4 mA/cm² Fast Charging Without Lithium Shorts',
          subtext:
            'Halide-enriched LLZO grain boundaries suppress electronic leakage by 3 orders of magnitude during 6C fast charge.',
          narration:
            'Solid-state batteries promise ultra-safe electric vehicles, yet crack during fast charging. By sealing ceramic seams with a four-percent halide skin, researchers achieve twelve-point-four milliamps per square centimeter without short circuits.',
          visualData: {
            metricValue: '12.4 mA/cm²',
            metricLabel: 'Room-Temp Critical Current Density',
            metricDelta: '5.6x vs Undoped LLZO',
          },
          svgCode: '',
        },
        {
          id: 's2',
          chapterLabel: '02. Gap',
          durationSec: 45,
          visualType: 'problem_vs_solution',
          headline: 'Why Solid Electrolytes Fail Above 2 mA/cm²',
          subtext:
            'Stray electrons leak along porous ceramic grain boundaries, nucleating metallic lithium filaments.',
          narration:
            'Conventional garnet ceramics conduct lithium ions rapidly inside each crystal grain. Unfortunately, their microscopic boundaries leak stray electrons that reduce lithium ions into sharp metallic dendrites.',
          visualData: {
            gapTitle: 'Undoped Ta-LLZO Boundary',
            gapDetail: 'Electronic conductivity reaches 10⁻⁸ S/cm, nucleating dendrites at 2.2 mA/cm².',
            solutionTitle: '4% LiCl-LiF Sealed Grain',
            solutionDetail: '7.8 eV insulating halide interphase cuts leakage 1,000x at 1.5 MPa.',
          },
          svgCode: '',
        },
        {
          id: 's3',
          chapterLabel: '03. Method',
          durationSec: 50,
          visualType: 'concept_svg',
          headline: 'In-Situ LiCl-LiF Interphase Passivation',
          subtext:
            'Trace Cl⁻ and F⁻ dopants segregate exclusively to grain junctions during spark-plasma sintering.',
          narration:
            'Using cryo-STEM and secondary-ion mass spectrometry, the team proves chloride and fluoride ions migrate strictly to grain seams. They leave bulk lithium pathways completely open while blocking stray electrons.',
          visualData: { chartTitle: 'Grain-Boundary Bandgap Seal' },
          svgCode:
            '<svg viewBox="0 0 280 140"><polygon points="35,28 115,18 135,75 55,115 20,75" fill="#1D2029" stroke="#2DD4BF" stroke-width="2"/><polygon points="145,20 245,28 260,85 170,118 140,75" fill="#1D2029" stroke="#2DD4BF" stroke-width="2"/><line x1="138" y1="18" x2="140" y2="120" stroke="#D99B26" stroke-width="4" stroke-dasharray="5 3"/><text x="78" y="70" fill="#F4F3EF" font-size="10" text-anchor="middle">LLZO Grain</text><text x="200" y="72" fill="#F4F3EF" font-size="10" text-anchor="middle">LLZO Grain</text><text x="140" y="134" fill="#D99B26" font-size="9" text-anchor="middle">7.8 eV Halide Seal</text></svg>',
        },
        {
          id: 's4',
          chapterLabel: '04. Results',
          durationSec: 50,
          visualType: 'animated_chart',
          headline: '91.6% Capacity Retention After 1,200 Cycles (4C)',
          subtext:
            'Full Li | LLZO-ClF | NMC811 pouch cells sustain 99.94% average Coulombic efficiency.',
          narration:
            'In four-amp-hour multi-layer pouch prototypes cycled at fifteen-minute fast charge, capacity retention stays above ninety-one percent after twelve hundred cycles while unmodified garnet cells short out completely.',
          visualData: {
            chartTitle: 'Capacity Retention (%) Across 1,200 Fast Cycles',
            chartKind: 'area',
            primaryLabel: 'Doped LLZO Pouch',
            baselineLabel: 'Unmodified LLZO',
            unit: '%',
            highlightNote: '91.6% @ 1,200 cycles',
            points: [
              { name: '0', primary: 100, baseline: 100 },
              { name: '300', primary: 97.4, baseline: 81.2 },
              { name: '600', primary: 95.1, baseline: 54.0 },
              { name: '900', primary: 93.2, baseline: 22.0 },
              { name: '1200', primary: 91.6, baseline: 0 },
            ],
          },
          svgCode: '',
        },
        {
          id: 's5',
          chapterLabel: '05. Limits',
          durationSec: 40,
          visualType: 'takeaway_limits',
          headline: 'Scaling Prospects & Manufacturing Caveats',
          subtext:
            'Low stack pressure matches existing pouch tooling, though sintering atmosphere needs strict moisture control.',
          narration:
            'This breakthrough removes the heavy mechanical clamps previously required for solid batteries. Still, factories must control halide volatility during high-temperature sintering and verify cycling stability below zero degrees Celsius.',
          visualData: {
            impacts: [
              'Sustains 12.4 mA/cm² plating at commercial 1.5 MPa stack pressure',
              '99.94% Coulombic efficiency across 1,200 4C fast-charge cycles',
            ],
            limits: [
              'Spark-plasma sintering requires dry inert atmosphere (<1 ppm H₂O)',
              'Sub-zero (-20 °C) cold-cranking performance remains to be benchmarked',
            ],
          },
          svgCode: '',
        },
      ],
      summaries: {
        eli5: 'Fast-charging a solid battery normally pushes tiny metal spikes through microscopic cracks in the ceramic wall, causing a short circuit. By baking a tiny pinch of salt-like halides into the seams between ceramic grains, those cracks seal up so electric cars can charge in 15 minutes safely.',
        practitioner:
          'Co-doping Ta-substituted LLZO with 4 mol% LiCl-LiF during spark-plasma sintering forms an amorphous Li-halide grain-boundary phase (bandgap 7.8 eV) that cuts electronic conductivity from 10⁻⁸ to 10⁻¹¹ S/cm while maintaining 1.1 mS/cm bulk Li⁺ transport. Pouch cells cycle 1,200 times at 4C under 1.5 MPa stack pressure.',
        scholarly:
          'Nair et al. demonstrate that halide segregation at cubic LLZO grain boundaries elevates the local conduction-band minimum and suppresses grain-boundary electron injection under high overpotentials. Operando neutron depth profiling confirms uniform Li stripping/plating up to 12.4 mA/cm² (areal capacity 6.2 mAh/cm²) with 99.94% mean Coulombic efficiency.',
      },
      glossary: [
        { term: 'Critical Current Density (CCD)', definition: 'Maximum current per unit area before lithium filaments penetrate the solid electrolyte.', timestampSec: 12 },
        { term: 'LLZO Garnet', definition: 'Lithium lanthanum zirconium oxide, a leading ceramic solid-state electrolyte.', timestampSec: 92 },
        { term: 'Coulombic Efficiency', definition: 'Ratio of charge extracted during discharge to charge injected during charging.', timestampSec: 152 },
      ],
      bibtex: `@article{nair2026halide,\n  title={Halide-Doped Garnet Solid Electrolytes Eliminating Lithium Dendrites at 12 mA/cm2},\n  author={Nair, Priya and Lindqvist, Lukas and Chen, Jian-Wei},\n  journal={Nature Energy},\n  year={2026},\n  doi={10.1038/s41560-026-01942}\n}`,
      factCheckScore: 98.2,
      flaggedCount: 0,
      viewCount: 2890,
      publishedAt: '2026-01-28',
    },
  },

  // 2. AI & ML (Preprint) — kinetic_hook, equation_reveal, animated_flowchart, animated_chart, takeaway_limits
  {
    paper: {
      id: '10-48550-arXiv-2602-11408',
      doi: '10.48550/arXiv.2602.11408',
      title: 'Adaptive Test-Time Compute Routing in Sparse Mixture-of-Experts Reasoning',
      authors: ['Dr. Elena Rostova', 'Kenji Takahashi', 'Prof. Marcus Vance'],
      year: 2026,
      publishedAt: '2026-02-19',
      venue: 'arXiv cs.LG',
      isPreprint: true,
      openAccessLicense: 'CC-BY-4.0',
      domain: 'AI & ML',
      field: 'Machine Learning Systems',
      topics: ['Test-Time Compute', 'Mixture of Experts', 'Token Routing', 'Reasoning'],
      citations: 48,
      trendScore: 96.4,
      sourceUrl: 'https://arxiv.org/abs/2602.11408',
      pdfUrl: 'https://arxiv.org/pdf/2602.11408',
      status: 'published',
    },
    reel: {
      id: '10-48550-arXiv-2602-11408',
      paperId: '10-48550-arXiv-2602-11408',
      title: 'Adaptive Test-Time Compute Routing in Sparse Mixture-of-Experts Reasoning',
      hookLine:
        'Why spend 8,000 thinking tokens on an easy question? Entropy-gated routing cuts inference cost 61% without losing math accuracy.',
      totalDurationSec: 210,
      chapters: [
        { id: 'c1', label: '01. Hook', startSec: 0, endSec: 38 },
        { id: 'c2', label: '02. Gap', startSec: 38, endSec: 80 },
        { id: 'c3', label: '03. Method', startSec: 80, endSec: 130 },
        { id: 'c4', label: '04. Results', startSec: 130, endSec: 175 },
        { id: 'c5', label: '05. Limits', startSec: 175, endSec: 210 },
      ],
      scenes: [
        {
          id: 's1',
          chapterLabel: '01. Hook',
          durationSec: 38,
          visualType: 'kinetic_hook',
          headline: '61.4% Inference FLOPs Saved on Reasoning Benchmarks',
          subtext:
            'Adaptive MoE routing halts wasteful over-thinking on trivial lookups while expanding search on multi-step proofs.',
          narration:
            'Why spend eight thousand thinking tokens on an easy question? By measuring model uncertainty mid-pass, entropy-gated routing cuts serving cost by over sixty percent while matching frontier accuracy.',
          visualData: {
            metricValue: '61.4%',
            metricLabel: 'FLOP Reduction at Iso-Accuracy',
            metricDelta: '-3.1x Median Latency',
          },
          svgCode: '',
        },
        {
          id: 's2',
          chapterLabel: '02. Gap',
          durationSec: 42,
          visualType: 'equation_reveal',
          headline: 'Measuring Uncertainty Mid-Forward-Pass',
          subtext:
            'A tiny probe reads layer-12 Logit Entropy before committing GPU memory to deep tree search.',
          narration:
            'Running an external reward model after every draft wastes latency. Instead, a two-layer probe evaluates calibrated Shannon entropy directly from hidden states at token thirty-two.',
          visualData: {
            formula: 'k(t) = 2 + 6 · 𝟙[ H(z₁₂) > τ ]',
            formulaCaption: 'Dynamic Top-k Expert Routing Gate at Layer 12',
            variables: [
              { symbol: 'H(z₁₂)', meaning: 'Layer-12 Shannon Logit Entropy' },
              { symbol: 'τ', meaning: 'Platt-calibrated uncertainty threshold' },
              { symbol: 'k(t)', meaning: 'Active MoE experts (2 fast vs 8 deep)' },
            ],
          },
          svgCode: '',
        },
        {
          id: 's3',
          chapterLabel: '03. Method',
          durationSec: 50,
          visualType: 'animated_flowchart',
          headline: '4-Stage Entropy-Gated Depth Pipeline',
          subtext:
            'Tokens route dynamically from lightweight 2-expert decoding into 8-expert tree expansion only when divergence spikes.',
          narration:
            'First, the prompt enters standard embedding layers. Second, the layer-twelve probe checks logit dispersion. Third, confident queries exit fast with two experts, while ambiguous proofs unlock eight-expert beam verification.',
          visualData: {
            steps: [
              { title: '1. Prefix Encode', detail: 'First 32 tokens pass through shared attention blocks' },
              { title: '2. Layer-12 Probe', detail: 'Linear head computes Logit Entropy H(z₁₂)' },
              { title: '3. Dynamic MoE Gate', detail: 'Switches between k=2 fast lane and k=8 deep lane' },
              { title: '4. KV-Budget Exit', detail: 'Frees KV-Cache Pressure for hard batch items' },
            ],
          },
          svgCode: '',
        },
        {
          id: 's4',
          chapterLabel: '04. Results',
          durationSec: 45,
          visualType: 'animated_chart',
          headline: 'Pareto Frontier: Accuracy vs. Thinking Tokens',
          subtext:
            'Across GPQA-Diamond, adaptive MoE routing reaches 89.2% accuracy with 2.4k mean tokens vs 6.2k baseline.',
          narration:
            'Look at the scaling curve: uniform chain-of-thought sampling plateaus early unless compute budgets exceed six thousand tokens. Adaptive routing hits peak accuracy below twenty-five hundred tokens.',
          visualData: {
            chartTitle: 'GPQA-Diamond Accuracy (%) by Compute Budget',
            chartKind: 'line',
            primaryLabel: 'Adaptive MoE Router',
            baselineLabel: 'Uniform CoT Baseline',
            unit: '%',
            highlightNote: '+7.4 pp @ 4k tokens',
            points: [
              { name: '512', primary: 71.2, baseline: 58.4 },
              { name: '1k', primary: 81.5, baseline: 66.1 },
              { name: '2k', primary: 87.9, baseline: 74.0 },
              { name: '4k', primary: 89.2, baseline: 81.8 },
              { name: '8k', primary: 89.6, baseline: 85.4 },
            ],
          },
          svgCode: '',
        },
        {
          id: 's5',
          chapterLabel: '05. Limits',
          durationSec: 35,
          visualType: 'takeaway_limits',
          headline: 'Production Impact & Calibration Limits',
          subtext:
            'Cuts KV-Cache Pressure by 54% under continuous batching, though threshold τ shifts across domains.',
          narration:
            'In production serving, easy queries finish fast and release KV-cache memory for complex derivations. However, threshold tau requires light re-calibration when shifting from math to creative writing.',
          visualData: {
            impacts: [
              'Reduces serving FLOPs 61.4% and KV-Cache Pressure 54% in mixed batches',
              'Zero extra verifier model parameters or post-hoc reranking latency',
            ],
            limits: [
              'Entropy threshold τ needs domain-specific calibration on 500 validation prompts',
              'Evaluated strictly on open-weight 70B MoE checkpoints; closed APIs untested',
            ],
          },
          svgCode: '',
        },
      ],
      summaries: {
        eli5: 'Imagine doing homework where easy addition takes two seconds, while hard geometry gets ten minutes of scratch paper. This paper teaches an AI to check how confused it feels after reading a question and only spend heavy brainpower on the genuinely tricky steps.',
        practitioner:
          'Instead of running a fixed thinking-token budget or expensive external process reward models, the authors attach a 2-layer entropy probe at transformer layer 12. When hidden-state logit entropy exceeds threshold τ, the MoE router expands active experts from k=2 to k=8 and allocates tree-search rollouts, cutting serving FLOPs by 61.4% at parity accuracy.',
        scholarly:
          'Rostova et al. formulate test-time compute allocation as a constrained MDP over token-level epistemic uncertainty. Using layer-12 Shannon entropy H(z_t) calibrated via Platt scaling on validation rollouts, dynamic top-k MoE routing achieves Pareto dominance on GPQA-Diamond (+3.8 pp at 8k budget) and reduces KV-cache pressure by 54% under continuous batching.',
      },
      glossary: [
        { term: 'Mixture-of-Experts (MoE)', definition: 'A sparse neural architecture activating only a subset k of feed-forward expert networks per token.', timestampSec: 16 },
        { term: 'Logit Entropy', definition: 'Shannon entropy of the next-token probability distribution, measuring model uncertainty mid-generation.', timestampSec: 52 },
        { term: 'KV-Cache Pressure', definition: 'GPU memory consumed storing attention keys and values across long reasoning sequences.', timestampSec: 182 },
      ],
      bibtex: `@article{rostova2026adaptive,\n  title={Adaptive Test-Time Compute Routing in Sparse Mixture-of-Experts Reasoning},\n  author={Rostova, Elena and Takahashi, Kenji and Vance, Marcus},\n  journal={arXiv preprint arXiv:2602.11408},\n  year={2026}\n}`,
      factCheckScore: 94.5,
      flaggedCount: 0,
      viewCount: 1420,
      publishedAt: '2026-02-19',
    },
  },

  // 3. Biotech (Peer-Reviewed) — kinetic_hook, problem_vs_solution, concept_svg, animated_chart, takeaway_limits
  {
    paper: {
      id: '10-1126-science-adp8841',
      doi: '10.1126/science.adp8841',
      title: 'Programmable Bridge-RNA Recombinases for Scarless Kilobase Chromosomal Integration',
      authors: ['Dr. Sofia Alvarez', 'Dr. Mateo Park', 'Prof. Hannah Sterling'],
      year: 2026,
      publishedAt: '2026-02-05',
      venue: 'Science',
      isPreprint: false,
      openAccessLicense: 'CC-BY-4.0',
      domain: 'Biotech',
      field: 'Genome Engineering',
      topics: ['CRISPR', 'Bridge Recombinase', 'Gene Insertion', 'Synthetic Biology'],
      citations: 89,
      trendScore: 95.8,
      sourceUrl: 'https://doi.org/10.1126/science.adp8841',
      pdfUrl: 'https://doi.org/10.1126/science.adp8841',
      status: 'published',
    },
    reel: {
      id: '10-1126-science-adp8841',
      paperId: '10-1126-science-adp8841',
      title: 'Programmable Bridge-RNA Recombinases for Scarless Kilobase Chromosomal Integration',
      hookLine:
        'CRISPR cuts DNA like scissors, risking breaks. Engineered bridge-RNA recombinases swap 12-kilobase genes in one scarless molecular handshake.',
      totalDurationSec: 200,
      chapters: [
        { id: 'c1', label: '01. Hook', startSec: 0, endSec: 36 },
        { id: 'c2', label: '02. Gap', startSec: 36, endSec: 76 },
        { id: 'c3', label: '03. Method', startSec: 76, endSec: 122 },
        { id: 'c4', label: '04. Results', startSec: 122, endSec: 165 },
        { id: 'c5', label: '05. Limits', startSec: 165, endSec: 200 },
      ],
      scenes: [
        {
          id: 's1',
          chapterLabel: '01. Hook',
          durationSec: 36,
          visualType: 'kinetic_hook',
          headline: '64.8% Scarless 12-kb Gene Insertion in T Cells',
          subtext:
            'Programmable Bridge RNA orchestrates concerted DNA strand swap without triggering double-strand breaks.',
          narration:
            'Standard CRISPR cuts DNA like scissors and hopes cells stitch repairs cleanly. Engineered Bridge RNA recombinases swap twelve-kilobase therapeutic genes in one scarless molecular handshake.',
          visualData: {
            metricValue: '64.8%',
            metricLabel: '12-kb Safe-Harbor Locus Integration',
            metricDelta: '<0.02% Indel Rate',
          },
          svgCode: '',
        },
        {
          id: 's2',
          chapterLabel: '02. Gap',
          durationSec: 40,
          visualType: 'problem_vs_solution',
          headline: 'Escaping Double-Strand DNA Breaks & Indels',
          subtext:
            'Multi-kilobase gene delivery previously required error-prone Cas9 cuts or multi-enzyme prime editing.',
          narration:
            'Whenever Cas9 cleaves both DNA strands, cells activate p53 stress alarms and introduce unwanted Indel mutations. Evolved IS110 recombinases hold both ends tightly during exchange so breaks never expose.',
          visualData: {
            gapTitle: 'Cas9-HDR Double-Strand Cut',
            gapDetail: 'Leaves toxic exposed breaks, triggering Indel scars and ~19% 12-kb yield.',
            solutionTitle: 'EvoBridge Dual-Loop Handshake',
            solutionDetail: 'Simultaneous target + donor pairing cuts Indel risk below 0.02%.',
          },
          svgCode: '',
        },
        {
          id: 's3',
          chapterLabel: '03. Method',
          durationSec: 46,
          visualType: 'concept_svg',
          headline: 'Dual-Loop Bridge-RNA Synaptic Complex',
          subtext:
            'Three catalytic tetrad mutations boost nuclear activity 14-fold inside human chromatin.',
          narration:
            'Directed evolution reshaped the IS110 catalytic pocket to thrive inside human cell nuclei. Two independent RNA loops grip both the target genome site and incoming donor cassette.',
          visualData: { chartTitle: 'Synaptic Tetramer Mechanics' },
          svgCode:
            '<svg viewBox="0 0 280 140"><circle cx="95" cy="52" r="24" fill="#16181F" stroke="#2DD4BF" stroke-width="1.8"/><text x="95" y="56" fill="#F4F3EF" font-size="9" text-anchor="middle">Target Loop</text><circle cx="185" cy="52" r="24" fill="#16181F" stroke="#D99B26" stroke-width="1.8"/><text x="185" y="56" fill="#F4F3EF" font-size="9" text-anchor="middle">Donor Loop</text><path d="M119 52 L161 52" stroke="#F4F3EF" stroke-width="1.5" stroke-dasharray="3 2"/><rect x="75" y="92" width="130" height="28" rx="4" fill="#1D2029" stroke="#2A2E39"/><text x="140" y="110" fill="#2DD4BF" font-size="10" text-anchor="middle">Concerted Strand Swap</text></svg>',
        },
        {
          id: 's4',
          chapterLabel: '04. Results',
          durationSec: 43,
          visualType: 'animated_chart',
          headline: 'Payload Size Independence from 1 kb to 12 kb',
          subtext:
            'Insertion efficiency remains above 60% across Safe-Harbor Locus targets TRAC and AAVS1.',
          narration:
            'Across primary human T cells, prime-editing hybrids drop steeply as cargo size grows. EvoBridge maintains nearly sixty-five percent efficiency even at twelve kilobases.',
          visualData: {
            chartTitle: 'Integration Efficiency (%) by Cargo Size',
            chartKind: 'bar',
            primaryLabel: 'EvoBridge-IS110',
            baselineLabel: 'PE-Bxb1 Two-Step',
            unit: '%',
            highlightNote: '3.4x higher @ 12 kb',
            points: [
              { name: '1 kb', primary: 71.4, baseline: 44.2 },
              { name: '4 kb', primary: 68.9, baseline: 36.8 },
              { name: '8 kb', primary: 66.2, baseline: 28.5 },
              { name: '12 kb', primary: 64.8, baseline: 19.1 },
            ],
          },
          svgCode: '',
        },
        {
          id: 's5',
          chapterLabel: '05. Limits',
          durationSec: 35,
          visualType: 'takeaway_limits',
          headline: 'Clinical Outlook & Delivery Hurdles',
          subtext:
            '99.4% genome-wide specificity proven by long-read sequencing, awaiting in-vivo lipid nanoparticle trials.',
          narration:
            'Because both DNA strands require fourteen-base RNA pairing, off-target swaps drop to background levels. Next, teams must optimize non-viral delivery for tissues outside ex-vivo T cells.',
          visualData: {
            impacts: [
              'Single-step 12-kb integration with 99.4% on-target fidelity',
              'Zero measurable p53 activation or chromosomal translocations',
            ],
            limits: [
              'Validated ex vivo in primary T cells; in-vivo LNP delivery pending',
              'Requires target sites matching minimal 2-bp core dinucleotide motif',
            ],
          },
          svgCode: '',
        },
      ],
      summaries: {
        eli5: 'Normal CRISPR works like cutting a sentence with scissors and hoping the cell pastes the new paragraph in right. Bridge-RNA works like a zipper with two halves: it grabs both the old DNA and the new gene at once and swaps them cleanly without leaving broken ends.',
        practitioner:
          'Using phage-assisted continuous evolution on the IS110 transposon family, the authors engineered EvoBridge-v3, an RNA-guided recombinase that inserts 12-kb DNA cargos into human safe-harbor loci at 64.8% efficiency with <0.02% indels, eliminating the two-step prime-editing + Bxb1 workflow.',
        scholarly:
          'Alvarez et al. resolve the 2.6-Å cryo-EM structure of the evolved IS110 tetramer bound to bipartite bridge RNA, demonstrating how RuvC-independent nucleophilic serine attack mediates concerted Holliday-junction resolution. Whole-genome long-read sequencing in primary CD4+ T cells confirms <0.05% off-target integration and absence of p53 pathway activation.',
      },
      glossary: [
        { term: 'Bridge RNA', definition: 'A bispecific non-coding RNA containing independent loops that recognize both target and donor DNA.', timestampSec: 18 },
        { term: 'Indel', definition: 'Unwanted small DNA insertions or deletions caused by error-prone break repair.', timestampSec: 46 },
        { term: 'Safe-Harbor Locus', definition: 'Genomic site where inserted transgenes express reliably without disrupting native genes.', timestampSec: 130 },
      ],
      bibtex: `@article{alvarez2026bridge,\n  title={Programmable Bridge-RNA Recombinases for Scarless Kilobase Chromosomal Integration},\n  author={Alvarez, Sofia and Park, Mateo and Sterling, Hannah},\n  journal={Science},\n  year={2026},\n  doi={10.1126/science.adp8841}\n}`,
      factCheckScore: 97.4,
      flaggedCount: 0,
      viewCount: 2150,
      publishedAt: '2026-02-05',
    },
  },

  // 4. Physics / Quantum (Peer-Reviewed) — kinetic_hook, problem_vs_solution, animated_flowchart, animated_chart, takeaway_limits
  {
    paper: {
      id: '10-1103-PhysRevLett-136-040501',
      doi: '10.1103/PhysRevLett.136.040501',
      title: 'Fault-Tolerant Logical Qubit Memory Beyond Break-Even on Reconfigurable Neutral-Atom Arrays',
      authors: ['Dr. Leo Zhang', 'Dr. Nadia Kowalski', 'Prof. David Ashworth'],
      year: 2026,
      publishedAt: '2026-02-11',
      venue: 'Physical Review Letters',
      isPreprint: false,
      openAccessLicense: 'CC-BY-4.0',
      domain: 'Physics',
      field: 'Quantum Information',
      topics: ['Quantum Error Correction', 'Neutral Atoms', 'qLDPC Codes', 'Logical Qubits'],
      citations: 74,
      trendScore: 94.7,
      sourceUrl: 'https://doi.org/10.1103/PhysRevLett.136.040501',
      pdfUrl: 'https://doi.org/10.1103/PhysRevLett.136.040501',
      status: 'published',
    },
    reel: {
      id: '10-1103-PhysRevLett-136-040501',
      paperId: '10-1103-PhysRevLett.136.040501',
      title: 'Fault-Tolerant Logical Qubit Memory Beyond Break-Even on Reconfigurable Neutral-Atom Arrays',
      hookLine:
        'By physically shuttling rubidium atoms with optical tweezers, a 280-atom qLDPC memory outlives individual physical qubits by 4.2x.',
      totalDurationSec: 210,
      chapters: [
        { id: 'c1', label: '01. Hook', startSec: 0, endSec: 38 },
        { id: 'c2', label: '02. Gap', startSec: 38, endSec: 80 },
        { id: 'c3', label: '03. Method', startSec: 80, endSec: 128 },
        { id: 'c4', label: '04. Results', startSec: 128, endSec: 175 },
        { id: 'c5', label: '05. Limits', startSec: 175, endSec: 210 },
      ],
      scenes: [
        {
          id: 's1',
          chapterLabel: '01. Hook',
          durationSec: 38,
          visualType: 'kinetic_hook',
          headline: '4.2x Logical Lifetime Beyond QEC Break-Even',
          subtext:
            '[[72, 12, 6]] qLDPC Code encoding protects 12 logical qubits simultaneously in a 280-atom array.',
          narration:
            'Quantum error correction only helps when encoded memory outlives raw physical qubits. Using laser tweezers to shuttle rubidium atoms, researchers beat the Break-Even Point by four-point-two times.',
          visualData: {
            metricValue: '4.2x',
            metricLabel: 'Logical Coherence Extension',
            metricDelta: '0.38% Error / Round',
          },
          svgCode: '',
        },
        {
          id: 's2',
          chapterLabel: '02. Gap',
          durationSec: 42,
          visualType: 'problem_vs_solution',
          headline: 'Breaking the 2D Surface Code Overhead Bottleneck',
          subtext:
            'Static chip wires restrict qubits to nearest-neighbor gates, demanding massive physical overhead.',
          narration:
            'Fixed superconducting chips require hundreds of physical qubits just to protect one logical bit. Neutral atoms move freely in space, unlocking dense non-local error correction codes.',
          visualData: {
            gapTitle: 'Planar Surface Code (2D Fixed)',
            gapDetail: 'Nearest-neighbor wiring requires 72 physical qubits per d=6 logical qubit.',
            solutionTitle: 'Bivariate qLDPC + Optical Shuttling',
            solutionDetail: 'Long-range tweezer routing needs only 12 physical qubits per logical qubit.',
          },
          svgCode: '',
        },
        {
          id: 's3',
          chapterLabel: '03. Method',
          durationSec: 48,
          visualType: 'animated_flowchart',
          headline: 'Zoned Storage, Rydberg Blockade & Replenish Loop',
          subtext:
            'Acousto-optic deflectors glide atoms 120 µm in 180 µs with less than 0.04% heating loss.',
          narration:
            'First, data atoms rest in shielded storage. Next, tweezers move pairs into the Rydberg Blockade zone for parallel CZ gates. Finally, mid-circuit imaging reads ancillas while fresh atoms replenish losses.',
          visualData: {
            steps: [
              { title: '1. Hyperfine Storage', detail: 'Data qubits shielded from stray gate lasers' },
              { title: '2. Tweezer Shuttle', detail: '180 µs coherent transport for non-local checks' },
              { title: '3. Rydberg Blockade', detail: 'Parallel transversal CZ entanglement' },
              { title: '4. Syndrome Decode', detail: 'Real-time BP-OSD decoder & atom reload' },
            ],
          },
          svgCode: '',
        },
        {
          id: 's4',
          chapterLabel: '04. Results',
          durationSec: 47,
          visualType: 'animated_chart',
          headline: 'Logical Survival Across 24 QEC Rounds',
          subtext:
            'Repeated syndrome extraction sustains 91.2% fidelity while unencoded rubidium atoms decay to 58%.',
          narration:
            'Across twenty-four consecutive error-correction cycles, the twelve-qubit logical block holds ninety-one percent fidelity while unencoded physical rubidium qubits lose nearly half their coherence.',
          visualData: {
            chartTitle: 'State Fidelity (%) Across 24 QEC Rounds',
            chartKind: 'area',
            primaryLabel: '[[72,12,6]] Logical',
            baselineLabel: 'Physical Rb-87 Qubit',
            unit: '%',
            highlightNote: '+33.2 pp @ Round 24',
            points: [
              { name: 'R0', primary: 99.6, baseline: 99.8 },
              { name: 'R6', primary: 97.4, baseline: 87.2 },
              { name: 'R12', primary: 95.3, baseline: 75.8 },
              { name: 'R18', primary: 93.1, baseline: 66.4 },
              { name: 'R24', primary: 91.2, baseline: 58.0 },
            ],
          },
          svgCode: '',
        },
        {
          id: 's5',
          chapterLabel: '05. Limits',
          durationSec: 35,
          visualType: 'takeaway_limits',
          headline: 'Path to 100 Logical Qubits & Cycle Speed Limits',
          subtext:
            'Cuts hardware qubit overhead 6x, though optical shuttling keeps cycle times in the millisecond regime.',
          narration:
            'Non-local qLDPC encoding slashes qubit overhead sixfold. Still, mechanical laser shuttling means each error-correction cycle runs slower than solid-state microwave gates, requiring parallel laser banks to scale.',
          visualData: {
            impacts: [
              '6x reduction in physical qubits per logical qubit versus planar surface codes',
              'Demonstrates 12 simultaneous logical qubits beyond Break-Even Point',
            ],
            limits: [
              '1.4 ms QEC cycle time is ~1,000x slower than superconducting processors',
              'Non-Clifford magic-state distillation overhead not yet benchmarked',
            ],
          },
          svgCode: '',
        },
      ],
      summaries: {
        eli5: 'Quantum bits forget their information in milliseconds. Instead of locking atoms in place, scientists use tiny laser beams like tweezers to slide atoms around and team 72 of them up to protect 12 sturdy logical bits—cutting the hardware needed by six times.',
        practitioner:
          'By exploiting non-local connectivity in a 280-atom Rb-87 optical tweezer array, the authors implement a [[72,12,6]] bivariate bicycle qLDPC code with zoned Rydberg CZ gates and mid-circuit ancilla replacement. Across 24 QEC cycles, logical error per round hits 0.38%, exceeding physical qubit break-even by 4.2x.',
        scholarly:
          'Zhang et al. realize fault-tolerant syndrome extraction for high-rate bivariate bicycle qLDPC codes using parallel acousto-optic tweezer shuttling between shielded hyperfine storage and Rydberg blockade zones. Real-time belief-propagation + ordered-statistics decoding yields a logical error rate of 3.8×10⁻³ per cycle and demonstrates 6x qubit-encoding efficiency over surface codes.',
      },
      glossary: [
        { term: 'qLDPC Code', definition: 'Quantum low-density parity-check code achieving high logical qubit density via non-local checks.', timestampSec: 16 },
        { term: 'Rydberg Blockade', definition: 'Strong dipole interaction between excited neutral atoms enabling fast two-qubit CZ gates.', timestampSec: 96 },
        { term: 'Break-Even Point', definition: 'Threshold where an error-corrected logical qubit outlives the best constituent physical qubit.', timestampSec: 28 },
      ],
      bibtex: `@article{zhang2026fault,\n  title={Fault-Tolerant Logical Qubit Memory Beyond Break-Even on Reconfigurable Neutral-Atom Arrays},\n  author={Zhang, Leo and Kowalski, Nadia and Ashworth, David},\n  journal={Physical Review Letters},\n  volume={136},\n  pages={040501},\n  year={2026},\n  doi={10.1103/PhysRevLett.136.040501}\n}`,
      factCheckScore: 96.8,
      flaggedCount: 0,
      viewCount: 1930,
      publishedAt: '2026-02-11',
    },
  },

  // 5. Climate Science (Peer-Reviewed) — kinetic_hook, equation_reveal, animated_chart, concept_svg, takeaway_limits
  {
    paper: {
      id: '10-1038-s41558-026-02210',
      doi: '10.1038/s41558-026-02210',
      title: 'Sub-Grid Albedo & Methane Pulse Feedbacks in High-Latitude Boreal Permafrost Thaw',
      authors: ['Dr. Ingrid Solberg', 'Dr. Amara Okafor', 'Prof. Henrik Lind'],
      year: 2026,
      publishedAt: '2026-01-14',
      venue: 'Nature Climate Change',
      isPreprint: false,
      openAccessLicense: 'CC-BY-4.0',
      domain: 'Climate Science',
      field: 'Earth System Modeling',
      topics: ['Permafrost', 'Albedo Feedback', 'Methane Flux', 'Arctic Climate'],
      citations: 67,
      trendScore: 91.2,
      sourceUrl: 'https://doi.org/10.1038/s41558-026-02210',
      pdfUrl: 'https://doi.org/10.1038/s41558-026-02210',
      status: 'published',
    },
    reel: {
      id: '10-1038-s41558-026-02210',
      paperId: '10-1038-s41558-026-02210',
      title: 'Sub-Grid Albedo & Methane Pulse Feedbacks in High-Latitude Boreal Permafrost Thaw',
      hookLine:
        'Coarse climate grids average out abrupt thermokarst ponds. Resolving 30-meter thaw lakes reveals +0.18°C extra warming by 2100.',
      totalDurationSec: 195,
      chapters: [
        { id: 'c1', label: '01. Hook', startSec: 0, endSec: 36 },
        { id: 'c2', label: '02. Gap', startSec: 36, endSec: 76 },
        { id: 'c3', label: '03. Method', startSec: 76, endSec: 120 },
        { id: 'c4', label: '04. Results', startSec: 120, endSec: 162 },
        { id: 'c5', label: '05. Limits', startSec: 162, endSec: 195 },
      ],
      scenes: [
        {
          id: 's1',
          chapterLabel: '01. Hook',
          durationSec: 36,
          visualType: 'kinetic_hook',
          headline: '+42 GtC-eq Unaccounted Arctic Warming Feedback',
          subtext:
            'Thermokarst Pond collapse drops summer Surface Albedo from 0.24 to 0.07 inside 100-km climate grid cells.',
          narration:
            'Global climate models blur vast Arctic landscapes into hundred-kilometer squares. Resolving thirty-meter thaw ponds reveals forty-two gigatons of extra carbon-equivalent forcing by century end.',
          visualData: {
            metricValue: '+42 GtC',
            metricLabel: 'Additional Cumulative Feedback',
            metricDelta: '+0.18 °C SSP2-4.5 Shift',
          },
          svgCode: '',
        },
        {
          id: 's2',
          chapterLabel: '02. Gap',
          durationSec: 40,
          visualType: 'equation_reveal',
          headline: 'Non-Linear Radiative & Talik Methane Coupling',
          subtext:
            'Dark meltwater ponds absorb 3x more solar energy, carving deep unfrozen Talik chimneys.',
          narration:
            'Because solar absorption scales nonlinearly with pond area, averaging across a grid square misses runaway local heating and wintertime methane bubbling from deep unfrozen talik basins.',
          visualData: {
            formula: 'ΔF_sub = (α_tundra − α_pond) · S_down · f_pond + β · CH₄_talik',
            formulaCaption: 'Sub-Grid Shortwave + Anaerobic Talik Forcing',
            variables: [
              { symbol: 'α_pond', meaning: 'Dark meltwater Surface Albedo (0.07 vs 0.24)' },
              { symbol: 'f_pond', meaning: '30-m lidar Thermokarst Pond fraction' },
              { symbol: 'CH₄_talik', meaning: 'Year-round Talik anaerobic methane ebullition' },
            ],
          },
          svgCode: '',
        },
        {
          id: 's3',
          chapterLabel: '03. Method',
          durationSec: 44,
          visualType: 'concept_svg',
          headline: '4-Tile Sub-Grid Parameterization for CMIP7',
          subtext:
            'Distills 1.8 million km² of ArcticDEM lidar and Sentinel-2 SAR into <2% runtime overhead.',
          narration:
            'Instead of slowing down global ensembles with brute-force thirty-meter grids, the team maps satellite physics into four lightweight sub-grid tiles that fit straight inside existing Earth system models.',
          visualData: { chartTitle: 'Sub-Grid CMIP7 Tiling Scheme' },
          svgCode:
            '<svg viewBox="0 0 280 140"><rect x="28" y="25" width="95" height="90" fill="#16181F" stroke="#9DA3B0"/><rect x="36" y="33" width="38" height="35" fill="#1D2029" stroke="#2DD4BF"/><rect x="78" y="33" width="38" height="35" fill="#0E0F13" stroke="#D99B26"/><rect x="36" y="72" width="80" height="35" fill="#1D2029" stroke="#2A2E39"/><path d="M135 70 L175 70" stroke="#D99B26" stroke-width="2"/><rect x="182" y="42" width="76" height="56" rx="4" fill="#1D2029" stroke="#2DD4BF"/><text x="220" y="68" fill="#F4F3EF" font-size="10" text-anchor="middle">CMIP7 Tile</text><text x="220" y="84" fill="#2DD4BF" font-size="9" text-anchor="middle">94% R² Fit</text></svg>',
        },
        {
          id: 's4',
          chapterLabel: '04. Results',
          durationSec: 42,
          visualType: 'animated_chart',
          headline: 'Winter Methane Flux Surges in Deep Talik Lakes',
          subtext:
            'Observed SAR-tower sites show 61.3 g CH₄/m²/yr versus 19.2 predicted by gridded priors.',
          narration:
            'Comparing eddy-covariance towers against gridded priors reveals the gap: deep talik ponds emit over three times more annual methane per square meter than gradual active-layer soils.',
          visualData: {
            chartTitle: 'Annual CH4 Flux (g CH4 / m² / yr)',
            chartKind: 'bar',
            primaryLabel: 'Observed SAR-Tower',
            baselineLabel: 'Gridded Model Prior',
            unit: 'g/m²',
            highlightNote: '3.2x higher in Deep Talik',
            points: [
              { name: 'Dry Tundra', primary: 3.2, baseline: 2.9 },
              { name: 'Bog Fen', primary: 18.4, baseline: 14.1 },
              { name: 'Young Pond', primary: 46.7, baseline: 16.5 },
              { name: 'Deep Talik', primary: 61.3, baseline: 19.2 },
            ],
          },
          svgCode: '',
        },
        {
          id: 's5',
          chapterLabel: '05. Limits',
          durationSec: 33,
          visualType: 'takeaway_limits',
          headline: 'Carbon Budget Implications & Regional Caveats',
          subtext:
            'Narrows remaining 1.5 °C global carbon budget by ~9%, while Eurasian winter flux data remains sparse.',
          narration:
            'Adding sub-grid thermokarst feedbacks tightens global carbon budgets by roughly nine percent. Even so, sparse winter tower measurements in eastern Siberia leave regional uncertainty bands wide.',
          visualData: {
            impacts: [
              'Captures 94% of 30-m permafrost variance with <2% ESM compute cost',
              'Quantifies +0.18 °C extra warming under mid-range SSP2-4.5 pathway',
            ],
            limits: [
              'Winter ebullition measurements remain sparse across eastern Siberia',
              'Lateral drainage of mature lakes could partially offset late-century flux',
            ],
          },
          svgCode: '',
        },
      ],
      summaries: {
        eli5: 'When frozen northern ground melts quickly, it forms dark puddles that soak up sunlight instead of bouncing it away like snow. Because older climate simulations blurred huge areas together, they missed how fast these dark ponds heat up the soil and release trapped marsh gas.',
        practitioner:
          'Integrating 30-m ArcticDEM lidar and Sentinel-2 SAR inundation maps into a 4-tile sub-grid permafrost scheme resolves abrupt thermokarst albedo drops (0.24 -> 0.07) and winter talik CH4 ebullition, adding 42 GtC-eq cumulative forcing under SSP2-4.5 with <2% ESM runtime cost.',
        scholarly:
          'Solberg et al. couple pan-Arctic 30-m thermokarst probability fields with a two-column hydro-thermal talik parameterization inside CESM2. Accounting for sub-grid shortwave absorption and anaerobic methanogenesis increases high-latitude radiative feedback by 0.14 W/m² per K and narrows remaining 1.5 °C carbon budgets by ~9%.',
      },
      glossary: [
        { term: 'Thermokarst Pond', definition: 'Meltwater basin formed when ice-rich permafrost collapses unevenly.', timestampSec: 16 },
        { term: 'Talik', definition: 'A layer of year-round unfrozen ground nestled beneath thaw lakes in permafrost regions.', timestampSec: 52 },
        { term: 'Surface Albedo', definition: 'Fraction of incoming solar radiation reflected back to space by a surface.', timestampSec: 22 },
      ],
      bibtex: `@article{solberg2026subgrid,\n  title={Sub-Grid Albedo and Methane Pulse Feedbacks in High-Latitude Boreal Permafrost Thaw},\n  author={Solberg, Ingrid and Okafor, Amara and Lind, Henrik},\n  journal={Nature Climate Change},\n  year={2026},\n  doi={10.1038/s41558-026-02210}\n}`,
      factCheckScore: 96.0,
      flaggedCount: 0,
      viewCount: 1640,
      publishedAt: '2026-01-14',
    },
  },
];
