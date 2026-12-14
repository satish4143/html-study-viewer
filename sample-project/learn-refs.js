// Curated "where is this explained?" pointers, one list per lesson. Each pointer was added after reading the
// step: it marks a detail the step uses but does not explain, and names the topic (or frame) that explains it.
//   LEARN_REFS[code] = {
//     frames: { "<frame index>": [{ s?: step index (omit = every step), box?: exact box label, to: topic code,
//                                   frame?: target frame index, why: what the target explains }] },
//     flow:   { "<system-flow step index>": [{ to, frame?, why }] },
//     model:  { "<model-flow step index>": [{ to, frame?, why }] }   // F1 only
//   }
// Summary lessons (no hand-made frames) replay their system flow in frame 0, so they show the flow pointers there.
// Check with: node tools/check-lessons.js
window.LEARN_REFS = {
  "F1": {
    frames: {
      "0": [
        {"box":"Tokenizer","to":"F2","why":"how BPE splits text into token IDs"},
        {"box":"Embedding","to":"F1","frame":2,"why":"how an ID selects one embedding-table row"},
        {"box":"Attention","to":"F3","why":"how Q·K scores become weights over V"},
        {"box":"Layers","to":"F5","why":"what norm, attention, FFN and residuals do"},
        {"box":"Hidden row","to":"F1","frame":3,"why":"how N blocks refine rows at fixed width"},
        {"box":"Hidden row","to":"F5","why":"how residual adds build the final hidden row"},
        {"box":"LM head","to":"F1","frame":4,"why":"how hidden-row dot products become logits"},
        {"box":"LM head","to":"F7","why":"how logits turn into probabilities"},
        {"box":"Selection","to":"F7","why":"how temperature, top-p or greedy pick one ID"},
        {"s":4,"to":"F12","why":"how RoPE rotates q and k by position"},
        {"s":5,"to":"F5","frame":1,"why":"how RMSNorm rescales each row"},
        {"s":7,"to":"M1","why":"how much K and V each token caches"},
        {"s":8,"to":"F3","frame":1,"why":"how √d_k scaling and causal mask shape scores"}
      ],
      "1": [
        {"s":1,"to":"F2","frame":1,"why":"how BPE learns which pieces become tokens"}
      ],
      "2": [
        {"s":1,"to":"F12","why":"how RoPE encodes position inside q and k"}
      ],
      "3": [
        {"to":"F5","why":"what happens inside one block's attention and FFN"}
      ],
      "4": [
        {"s":2,"to":"F7","why":"how sampling can pick a non-max token"}
      ],
      "5": [
        {"s":1,"to":"F3","frame":3,"why":"why decode reads every cached K and V"},
        {"to":"F6","why":"why prefill is compute-bound and decode memory-bound"}
      ],
      "6": [
        {"to":"F8","why":"how TTFT and TPOT add up to latency"}
      ]
    },
    flow: {
      "0": [
        {"to":"F2","why":"how the tokenizer turns text into IDs"}
      ],
      "1": [
        {"to":"S1","why":"what RequestState tracks through its lifecycle"}
      ],
      "2": [
        {"to":"M2","why":"how KV blocks are mapped and allocated"}
      ],
      "3": [
        {"to":"S3","why":"how the per-step token budget is filled"},
        {"to":"S4","why":"when a request is admitted or kept waiting"}
      ],
      "4": [
        {"to":"M2","frame":1,"why":"how a block table maps tokens to blocks"}
      ],
      "6": [
        {"to":"F7","why":"how a sampler turns logits into one ID"}
      ],
      "7": [
        {"to":"F8","why":"how TTFT is measured and what it includes"}
      ],
      "8": [
        {"to":"H2","why":"why reading all weights caps decode speed"}
      ],
      "9": [
        {"to":"M2","frame":2,"why":"how blocks are allocated on demand and freed"}
      ],
      "11": [
        {"to":"S1","why":"which finish reasons end a request"}
      ]
    },
    model: {
      "4": [
        {"to":"F12","why":"how RoPE rotates q and k by position"}
      ],
      "5": [
        {"to":"F5","frame":1,"why":"how RMSNorm rescales each row"}
      ],
      "7": [
        {"to":"M1","why":"how much K and V each token caches"}
      ],
      "8": [
        {"to":"F3","frame":6,"why":"why softmax saturates without the √d_k scale"}
      ],
      "10": [
        {"to":"F5","frame":2,"why":"how o_proj recombines heads into d_model"}
      ],
      "11": [
        {"to":"F5","frame":3,"why":"how the SwiGLU FFN transforms each row"}
      ],
      "16": [
        {"to":"F7","why":"how temperature and top-p filters reshape logits"}
      ],
      "17": [
        {"to":"F2","frame":6,"why":"why streaming must buffer partial UTF-8 bytes"}
      ],
      "18": [
        {"to":"S1","why":"which stop conditions finish a request"}
      ]
    }
  },
  "F2": {
    frames: {
      "3": [
        {"s":1,"to":"F6","why":"why prefill cost scales with prompt tokens"},
        {"s":1,"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"}
      ],
      "4": [
        {"s":1,"to":"H2","why":"why decode reads every weight byte each step"}
      ],
      "5": [
        {"to":"M1","why":"how KV memory grows with token count"}
      ]
    },
    flow: {
      "0": [
        {"to":"S7","why":"why tokenization runs in a separate API process"}
      ],
      "3": [
        {"to":"S1","why":"what RequestState stores for each request"},
        {"to":"F1","frame":2,"why":"how each ID selects an embedding row"}
      ],
      "6": [
        {"to":"S3","why":"how the per-step token budget is set"},
        {"to":"M2","why":"how tokens fill fixed-size KV blocks"},
        {"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"}
      ],
      "7": [
        {"to":"F7","why":"how the sampler picks the next ID"}
      ]
    }
  },
  "F3": {
    frames: {
      "3": [
        {"to":"M1","why":"how much KV each token stores per layer"},
        {"to":"F4","why":"why KV heads can be fewer than query heads"}
      ],
      "4": [
        {"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"},
        {"to":"H2","why":"why bytes ÷ bandwidth sets the decode floor"},
        {"to":"F4","frame":1,"why":"why Llama-3-8B has only 8 KV heads"}
      ],
      "5": [
        {"to":"F6","frame":1,"why":"why prefill is compute-bound and decode memory-bound"}
      ]
    },
    flow: {
      "1": [
        {"to":"M2","why":"how KV blocks are mapped and allocated"},
        {"to":"F12","why":"how RoPE rotates keys before caching"}
      ],
      "4": [
        {"to":"F5","frame":2,"why":"how o_proj maps attention output back"}
      ],
      "5": [
        {"to":"F3","frame":4,"why":"how big per-step KV reads get at long context"}
      ],
      "6": [
        {"to":"M1","frame":1,"why":"how the KV-per-token formula is built"},
        {"to":"F4","why":"why KV heads can be fewer than query heads"}
      ]
    }
  },
  "F4": {
    frames: {
      "1": [
        {"to":"M1","frame":1,"why":"how the KV-per-token formula is built"},
        {"to":"K3","why":"how decode kernels read shared KV tiles"}
      ],
      "2": [
        {"to":"M1","frame":2,"why":"how the KV formula applies to Llama-3-8B"}
      ],
      "3": [
        {"to":"H2","why":"why decode step time follows bytes read"}
      ],
      "4": [
        {"to":"F12","why":"how RoPE rotates keys by position"}
      ],
      "5": [
        {"to":"M7","why":"why only ~56 GB is left for KV"}
      ],
      "6": [
        {"to":"F11","frame":0,"why":"where num_key_value_heads lives in config.json"},
        {"to":"D1","why":"how tensor parallelism splits heads across GPUs"}
      ]
    },
    flow: {
      "4": [
        {"to":"D1","why":"how tensor parallelism splits heads across GPUs"}
      ],
      "6": [
        {"to":"F4","frame":4,"why":"how MLA shrinks KV in DeepSeek-V3"}
      ]
    }
  },
  "F5": {
    frames: {
      "0": [
        {"s":1,"to":"F12","why":"how RoPE rotates Q and K by position"},
        {"s":1,"to":"F3","why":"how attention mixes information across tokens"}
      ],
      "2": [
        {"box":"RoPE","to":"F12","why":"how RoPE rotates Q and K by position"},
        {"box":"q / k / v_proj","to":"F4","frame":1,"why":"why k_proj and v_proj are only 1024 wide"},
        {"box":"attention","to":"F3","why":"how Q·K scores become weights over V"}
      ],
      "4": [
        {"s":1,"to":"F2","frame":4,"why":"why a 128K vocab costs ~1 B parameters"}
      ],
      "5": [
        {"to":"H2","why":"how the batch-1 decode floor is computed"}
      ],
      "6": [
        {"to":"H2","why":"why decode streams every weight each step"},
        {"to":"Q2","why":"how weight-only quantization cuts decode bytes"},
        {"to":"F9","why":"how MoE reads only some experts per token"}
      ]
    },
    flow: {
      "2": [
        {"to":"M2","frame":1,"why":"how KV rows land in paged blocks"}
      ],
      "6": [
        {"to":"F5","frame":3,"why":"how gate, up and down projections work"}
      ],
      "9": [
        {"to":"F1","frame":4,"why":"how the LM head turns a row into logits"}
      ]
    }
  },
  "F6": {
    frames: {
      "1": [
        {"to":"H1","why":"how the roofline ridge point is derived"}
      ],
      "2": [
        {"to":"F8","why":"how TTFT and TPOT are defined"}
      ],
      "3": [
        {"s":0,"to":"F3","frame":5,"why":"why prefill attention FLOPs grow as T²"}
      ],
      "4": [
        {"to":"H3","why":"why attention KV reads don't benefit from batching"}
      ],
      "5": [
        {"to":"M1","why":"how KV memory grows with batch and length"},
        {"to":"Q2","why":"why weight-only quantization speeds decode"}
      ],
      "6": [
        {"s":1,"to":"S3","why":"how chunk size follows the token budget"},
        {"to":"D4","why":"how separate prefill and decode GPUs work"}
      ]
    },
    flow: {
      "0": [
        {"to":"S3","why":"how the per-step token budget is filled"},
        {"to":"M2","why":"how KV blocks are mapped and allocated"}
      ],
      "1": [
        {"to":"S2","why":"how requests join and leave each iteration"}
      ],
      "2": [
        {"to":"M2","frame":3,"why":"how block tables locate each token's slot"}
      ],
      "4": [
        {"to":"K3","why":"how decode kernels gather KV via block tables"}
      ],
      "6": [
        {"to":"F8","why":"how TTFT is measured and what it includes"}
      ],
      "8": [
        {"to":"S3","why":"how chunked prefill splits a long prompt"}
      ]
    }
  },
  "F7": {
    frames: {
      "4": [
        {"to":"S11","why":"how a schema compiles into per-step token masks"}
      ],
      "5": [
        {"s":4,"box":"Grammar mask","to":"S11","why":"how grammar engines build masks fast"},
        {"s":5,"to":"F14","frame":4,"why":"why logits can change with batch size"}
      ],
      "7": [
        {"to":"H8","why":"how CPU work per step can starve the GPU"},
        {"s":1,"to":"S11","why":"how XGrammar precomputes most token checks"}
      ]
    },
    flow: {
      "5": [
        {"to":"F14","frame":4,"why":"why logits can change with batch size"}
      ],
      "6": [
        {"to":"S11","why":"how grammar masks are built each step"}
      ],
      "7": [
        {"to":"F7","frame":7,"why":"how mask building overlaps the GPU forward"}
      ]
    }
  },
  "F8": {
    frames: {
      "2": [
        {"to":"S2","why":"how requests join and leave the batch"}
      ],
      "3": [
        {"to":"H3","why":"why batching shares weight reads but not KV"}
      ],
      "5": [
        {"s":1,"to":"P1","why":"how SLOs are set on percentiles"}
      ],
      "6": [
        {"to":"P1","why":"how goodput counts requests meeting every SLO"},
        {"to":"P2","why":"how to benchmark with percentiles and goodput"}
      ]
    },
    flow: {
      "1": [
        {"to":"S3","why":"how the per-step token budget is filled"}
      ],
      "5": [
        {"to":"H3","why":"why KV reads grow with batch size"}
      ],
      "6": [
        {"to":"S3","why":"how chunked prefill caps step time"}
      ],
      "7": [
        {"to":"P1","why":"how SLOs and goodput are defined"}
      ]
    }
  },
  "F9": {
    frames: {
      "0": [
        {"s":0,"to":"F5","frame":3,"why":"what the dense SwiGLU FFN computes"}
      ],
      "4": [
        {"to":"H2","why":"why decode time follows weight bytes read"}
      ],
      "5": [
        {"to":"M7","why":"why only ~72 GB per GPU is usable"}
      ],
      "6": [
        {"to":"D6","why":"how EP and hot-expert replication work"},
        {"s":1,"to":"D2","why":"how all-to-all dispatch and combine work"},
        {"s":1,"to":"H9","why":"which interconnect bandwidths limit all-to-all"}
      ]
    },
    flow: {
      "0": [
        {"to":"F5","why":"where n2 comes from in the block"}
      ],
      "4": [
        {"to":"D6","why":"how hot experts set step time in EP"}
      ],
      "6": [
        {"to":"F9","frame":4,"why":"how experts touched grows with batch"}
      ],
      "7": [
        {"to":"D2","why":"how all-to-all dispatch and combine work"}
      ]
    }
  },
  "F10": {
    frames: {
      "1": [
        {"s":1,"to":"S6","why":"how speculative decoding cuts TPOT"},
        {"s":1,"to":"M6","why":"how FP8 KV halves cache bytes"}
      ],
      "2": [
        {"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"}
      ],
      "3": [
        {"to":"M7","why":"why only ~56 GB is left for KV"}
      ],
      "4": [
        {"to":"M4","why":"how recompute and swap preemption work"},
        {"to":"S4","why":"how admission keeps KV from running out"}
      ],
      "6": [
        {"s":1,"box":"Speculative decoding","to":"S6","why":"how draft tokens are verified in one pass"},
        {"s":2,"box":"FP8 KV / offload","to":"M6","why":"how FP8 KV halves cache bytes"},
        {"s":2,"box":"FP8 KV / offload","to":"M5","why":"how KV is offloaded to CPU and NVMe"},
        {"s":3,"box":"Length-aware scheduling","to":"S5","why":"how shortest-predicted-first scheduling works"},
        {"s":4,"box":"Preemption policy","to":"M4","why":"when swap beats recompute for a victim"}
      ]
    },
    flow: {
      "4": [
        {"to":"M4","why":"how recompute and swap preemption work"}
      ],
      "6": [
        {"to":"M2","frame":6,"why":"how refcounts and copy-on-write share blocks"},
        {"to":"M3","why":"why only full blocks are hashed and shared"}
      ]
    }
  },
  "F11": {
    frames: {
      "0": [
        {"s":0,"box":"config.json","to":"F4","why":"why KV heads differ from query heads"},
        {"s":0,"box":"config.json","to":"F12","why":"what rope_theta and rope_scaling control"},
        {"s":1,"box":"tokenizer.json","to":"F2","why":"how vocab and merges turn text into IDs"},
        {"s":2,"box":"generation_config.json","to":"F7","why":"what temperature and top_p do"}
      ],
      "3": [
        {"s":1,"to":"F12","why":"how RoPE rotates q/k dimension pairs"},
        {"s":1,"to":"F14","why":"how logit diffs catch silent loading bugs"}
      ],
      "4": [
        {"s":1,"to":"D1","why":"how tensor parallelism slices each weight"}
      ],
      "5": [
        {"s":2,"box":"Pinned buffer","to":"H6","why":"why async copies need pinned host memory"},
        {"s":3,"to":"H9","why":"how PCIe and HBM bandwidth tiers compare"}
      ],
      "6": [
        {"to":"Q3","why":"why per-block scales keep 4-bit usable"}
      ],
      "7": [
        {"to":"O4","why":"what else adds to cold-start time"}
      ]
    },
    flow: {
      "0": [
        {"to":"M1","frame":1,"why":"how KV per token follows from config"}
      ],
      "4": [
        {"to":"D1","why":"how tensor parallelism splits weights across GPUs"}
      ],
      "5": [
        {"to":"Q2","why":"how AWQ/GPTQ weight-only formats work"},
        {"to":"F11","frame":6,"why":"how GGUF packs metadata and block-quant tensors"}
      ],
      "6": [
        {"to":"M7","why":"how the profiling pass sizes the KV pool"},
        {"to":"M2","why":"why KV is stored in 16-token blocks"}
      ]
    }
  },
  "F12": {
    flow: {
      "3": [
        {"to":"F11","frame":0,"why":"where rope_scaling sits in config.json"}
      ],
      "4": [
        {"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"}
      ],
      "6": [
        {"to":"M2","why":"how freed blocks return to the pool"}
      ]
    }
  },
  "F13": {
    flow: {
      "7": [
        {"to":"M2","why":"how KV blocks are mapped and allocated"},
        {"to":"M3","why":"how prefix caching reuses cached blocks"},
        {"to":"M4","why":"how preemption saves or drops request state"}
      ]
    }
  },
  "F14": {
    frames: {
      "1": [
        {"to":"Q1","why":"why BF16 keeps only ~3 significant digits"}
      ],
      "2": [
        {"box":"RoPE","to":"F12","why":"how RoPE rotates q/k pairs by position"},
        {"s":2,"to":"F11","frame":3,"why":"why HF and Meta pair RoPE dims differently"}
      ],
      "4": [
        {"to":"K3","why":"how split-K splits a reduction across blocks"}
      ],
      "6": [
        {"to":"Q1","why":"how many mantissa bits each dtype keeps"}
      ],
      "7": [
        {"to":"F4","frame":1,"why":"how query heads map to KV heads"},
        {"to":"M2","frame":3,"why":"how block tables index paged KV"},
        {"to":"F12","why":"how rope_scaling and sliding windows work"}
      ]
    },
    flow: {
      "1": [
        {"to":"Q1","why":"why BF16 keeps only ~3 significant digits"}
      ],
      "5": [
        {"to":"F14","frame":5,"why":"how near-tie margins flip greedy text"}
      ],
      "7": [
        {"to":"O5","why":"how golden logit tests gate CI merges"}
      ]
    }
  },
  "M1": {
    frames: {
      "1": [
        {"box":"× n_kv_heads","to":"F4","why":"how GQA makes KV heads fewer than query heads"},
        {"box":"× bytes","to":"M6","why":"how FP8 KV halves bytes per element"}
      ],
      "3": [
        {"to":"F4","why":"how query heads share K/V heads"}
      ],
      "4": [
        {"to":"M2","frame":1,"why":"why KV is stored in fixed-size blocks"}
      ],
      "5": [
        {"to":"M7","why":"why only 90% of GPU memory is usable"},
        {"to":"M6","why":"how FP8 KV halves cache bytes"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","frame":1,"why":"how a block table maps tokens to blocks"}
      ],
      "8": [
        {"to":"M2","why":"why KV is stored in 16-token blocks"}
      ],
      "9": [
        {"to":"F4","why":"how GQA shares K/V heads across queries"}
      ],
      "10": [
        {"to":"M4","why":"how preemption frees a request's blocks"},
        {"to":"X3","why":"how a free list manages fixed-size blocks"}
      ]
    }
  },
  "M2": {
    frames: {
      "3": [
        {"to":"K3","why":"how paged decode kernels gather KV blocks"}
      ],
      "4": [
        {"s":1,"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"}
      ],
      "6": [
        {"s":1,"to":"M3","why":"how hash chains find shared prefix blocks"}
      ]
    },
    flow: {
      "1": [
        {"to":"X3","why":"how a free list manages fixed-size blocks"},
        {"to":"S1","why":"what RequestState tracks through its lifecycle"}
      ],
      "7": [
        {"to":"M4","why":"what happens when no free block is left"}
      ],
      "8": [
        {"to":"K3","why":"how paged decode kernels gather KV blocks"}
      ],
      "9": [
        {"to":"S1","why":"which finish reasons end a request"}
      ]
    }
  },
  "M3": {
    frames: {
      "0": [
        {"s":2,"to":"M2","frame":6,"why":"how refcounts let tables share blocks"}
      ],
      "4": [
        {"to":"F6","frame":2,"why":"how prefill time follows FLOPs per token"},
        {"s":1,"to":"M1","frame":2,"why":"how 128 KiB of KV per token is derived"}
      ],
      "6": [
        {"to":"D5","why":"how routers send requests to the warmest cache"},
        {"to":"P3","why":"which prefix-cache metrics to export"}
      ]
    },
    flow: {
      "3": [
        {"to":"S3","why":"how the per-step token budget is filled"}
      ],
      "4": [
        {"to":"M2","frame":6,"why":"how copy-on-write protects shared blocks"}
      ],
      "7": [
        {"to":"M5","why":"how offload tiers keep evicted prefixes"}
      ]
    }
  },
  "M4": {
    frames: {
      "2": [
        {"s":2,"to":"H6","why":"why async copies need pinned host memory"},
        {"to":"H9","why":"what PCIe bandwidth a swap can expect"}
      ],
      "3": [
        {"to":"F4","frame":2,"why":"why MHA stores 4× more KV per token"}
      ],
      "5": [
        {"s":0,"to":"P3","why":"which preemption metrics to watch"},
        {"s":1,"to":"S4","why":"how admission control avoids thrashing"},
        {"s":1,"to":"M6","why":"how FP8 KV doubles cache capacity"}
      ]
    },
    flow: {
      "1": [
        {"to":"S5","why":"how priority classes order requests"}
      ],
      "4": [
        {"to":"S4","why":"when a waiting request is re-admitted"}
      ],
      "5": [
        {"to":"H6","why":"why async copies need pinned host memory"}
      ],
      "6": [
        {"to":"H9","why":"what bandwidth the PCIe link provides"},
        {"to":"M2","frame":1,"why":"how a block table maps tokens to blocks"}
      ],
      "7": [
        {"to":"S4","why":"how admission control avoids thrashing"}
      ]
    }
  },
  "M5": {
    frames: {
      "0": [
        {"to":"H9","why":"how RDMA, PCIe and NVLink bandwidths compare"}
      ],
      "2": [
        {"to":"F6","why":"why prefill time follows FLOPs per token"},
        {"to":"F4","frame":2,"why":"how GQA cuts KV bytes per token"}
      ],
      "3": [
        {"box":"prefix lookup","to":"M3","frame":1,"why":"how block hashes identify a cached prefix"},
        {"box":"allocate GPU blocks","to":"M2","frame":1,"why":"how blocks are allocated from the paged pool"},
        {"box":"DMA from pinned host","to":"H6","why":"why DMA needs pinned host memory"}
      ],
      "4": [
        {"to":"F3","frame":5,"why":"why prefill attention FLOPs grow as T²"}
      ]
    },
    flow: {
      "1": [
        {"to":"M3","why":"how prefix hashes key cached blocks"}
      ],
      "4": [
        {"to":"M2","frame":1,"why":"how a block table maps tokens to blocks"}
      ],
      "5": [
        {"to":"H6","why":"how streams and events overlap copy and compute"}
      ]
    }
  },
  "M6": {
    frames: {
      "0": [
        {"s":0,"to":"M1","why":"how KV bytes per token are computed"},
        {"s":2,"to":"Q3","why":"why small-block scales keep 4-bit usable"}
      ],
      "2": [
        {"s":0,"to":"Q1","why":"how FP8 E4M3 trades precision for range"}
      ],
      "3": [
        {"to":"H2","why":"why decode step time is bytes ÷ bandwidth"}
      ],
      "4": [
        {"to":"M7","why":"how the KV pool size is derived"}
      ],
      "6": [
        {"box":"store","to":"M2","why":"how KV is stored in fixed-size blocks"},
        {"box":"dequant in registers","to":"K3","why":"how decode kernels read paged KV"},
        {"to":"Q4","why":"which evals catch long-context quality loss"}
      ]
    },
    flow: {
      "3": [
        {"to":"M1","why":"where 128 KiB per token comes from"},
        {"to":"M2","why":"why KV lives in blocks of 16 tokens"}
      ],
      "5": [
        {"to":"H2","why":"why decode time is bytes read ÷ bandwidth"}
      ],
      "6": [
        {"to":"Q4","why":"how to validate quality before and after"}
      ]
    }
  },
  "M7": {
    frames: {
      "0": [
        {"s":1,"to":"S3","why":"what max_num_batched_tokens limits per step"},
        {"s":2,"to":"H6","why":"why CUDA graphs need static buffers"},
        {"s":4,"to":"M1","why":"where 128 KiB per token comes from"}
      ],
      "1": [
        {"box":"allocate KV","to":"M2","why":"how the pool is split into KV blocks"},
        {"box":"capture graphs","to":"H6","frame":6,"why":"why graphs are captured per batch size"}
      ],
      "2": [
        {"to":"S3","why":"how the token budget trades TTFT and TPOT"}
      ],
      "3": [
        {"s":0,"to":"M2","why":"why KV is carved into 16-token blocks"}
      ],
      "4": [
        {"s":1,"to":"Q2","why":"what FP8 weight quantization changes"}
      ],
      "5": [
        {"s":0,"to":"D1","why":"how tensor parallel splits weights and heads"},
        {"s":1,"to":"M6","why":"how FP8 KV halves bytes per token"}
      ]
    },
    flow: {
      "4": [
        {"to":"H6","frame":6,"why":"why graphs are captured per batch bucket"}
      ],
      "5": [
        {"to":"M2","why":"why blocks instead of per-token slots"}
      ],
      "6": [
        {"to":"X3","why":"why the block pool is a free-list allocator"}
      ],
      "7": [
        {"to":"S4","why":"how admission checks free KV blocks"}
      ],
      "8": [
        {"to":"S3","why":"how chunked prefill caps tokens per step"}
      ]
    }
  },
  "H1": {
    frames: {
      "3": [
        {"s":1,"to":"H2","why":"how weight bytes cap batch-1 decode speed"},
        {"s":2,"to":"K4","why":"how fusing elementwise ops saves bandwidth"},
        {"s":3,"to":"H3","why":"why batching raises arithmetic intensity"}
      ],
      "4": [
        {"box":"Cut bytes","to":"Q2","why":"how weight-only quantization cuts bytes"},
        {"box":"Raise AI","to":"H3","why":"why batch size raises linear-layer AI"}
      ],
      "6": [
        {"to":"H7","why":"how Nsight Compute shows % of roofline"},
        {"to":"K4","why":"how fusion fixes memory-bound small ops"}
      ]
    },
    flow: {
      "3": [
        {"to":"H2","why":"the full decode ceiling with KV bytes"}
      ],
      "5": [
        {"to":"S3","why":"how the scheduler mixes prefill and decode"}
      ],
      "6": [
        {"to":"F4","why":"how GQA shares one KV head across queries"}
      ],
      "7": [
        {"to":"H6","why":"how launch gaps inflate step time"},
        {"to":"H8","why":"how CPU work leaves the GPU idle"},
        {"to":"H7","why":"how to find gaps in a timeline trace"}
      ]
    }
  },
  "H2": {
    frames: {
      "0": [
        {"to":"H4","why":"the memory ladder from L2 to HBM"}
      ],
      "1": [
        {"to":"H2","frame":4,"why":"how KV reads lower the ceiling"}
      ],
      "2": [
        {"s":1,"to":"Q2","why":"why weight-only quantization speeds decode"}
      ],
      "4": [
        {"s":1,"to":"M1","why":"where 128 KiB per token comes from"},
        {"s":2,"to":"M6","why":"how FP8 KV halves the bytes read"}
      ],
      "5": [
        {"to":"D1","why":"how tensor parallel splits weights across GPUs"}
      ],
      "6": [
        {"to":"H6","why":"how CUDA graphs remove launch gaps"},
        {"to":"H8","why":"how async sampling hides CPU work"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","why":"how a block table maps tokens to blocks"}
      ],
      "5": [
        {"to":"H6","why":"how launch gaps add to step time"},
        {"to":"H8","why":"how scheduler and sampler time stall the GPU"}
      ],
      "6": [
        {"to":"H3","why":"how batching shares one weight read"},
        {"to":"S6","why":"how one weight read yields several tokens"},
        {"to":"Q2","why":"what FP8 weight quantization changes"}
      ]
    }
  },
  "H3": {
    frames: {
      "1": [
        {"to":"H1","why":"how the ridge point is derived"}
      ],
      "2": [
        {"s":1,"to":"M1","why":"why each token adds 128 KiB of KV"},
        {"s":1,"to":"M7","why":"how much GPU memory is left for KV"}
      ],
      "3": [
        {"to":"F8","why":"how throughput and per-user TPOT differ"}
      ],
      "4": [
        {"to":"F4","why":"why GQA query heads share KV heads"},
        {"to":"K3","why":"why decode attention stays memory-bound"}
      ],
      "6": [
        {"to":"P1","why":"how TPOT SLOs are set per traffic class"}
      ]
    },
    flow: {
      "1": [
        {"to":"S3","why":"how the per-step token budget works"}
      ],
      "2": [
        {"to":"M2","why":"how per-request block tables map KV"}
      ],
      "6": [
        {"to":"P1","why":"how latency SLOs and percentiles are set"}
      ],
      "7": [
        {"to":"S2","why":"how requests join and leave every step"},
        {"to":"S1","why":"what per-request state persists between steps"}
      ]
    }
  },
  "H4": {
    frames: {
      "1": [
        {"s":2,"to":"K1","why":"how GEMM tiles A and B in shared memory"}
      ],
      "2": [
        {"s":4,"to":"H9","why":"the NVLink and PCIe bandwidth tiers"}
      ],
      "5": [
        {"s":1,"to":"K1","why":"how GEMM kernels feed tensor-core MMA"},
        {"s":1,"to":"K6","why":"how CUTLASS builds tensor-core GEMMs"}
      ]
    },
    flow: {
      "1": [
        {"to":"K1","why":"how matmuls are tiled for reuse"}
      ],
      "4": [
        {"to":"K3","why":"how decode attention reads paged KV blocks"}
      ],
      "5": [
        {"to":"K2","why":"how FlashAttention keeps scores on-chip"}
      ]
    }
  },
  "H5": {
    frames: {
      "3": [
        {"box":"shared tile","to":"H5","frame":4,"why":"why the tile is padded to 33 columns"}
      ],
      "6": [
        {"to":"H7","why":"how Nsight Compute reports sector metrics"}
      ]
    },
    flow: {
      "3": [
        {"to":"F11","why":"how weights are loaded from checkpoints"}
      ],
      "4": [
        {"to":"M2","why":"how block tables scatter KV across blocks"},
        {"to":"K3","why":"how paged kernels gather KV blocks"}
      ],
      "5": [
        {"to":"H5","frame":4,"why":"how bank conflicts serialize shared reads"}
      ]
    }
  },
  "H6": {
    frames: {
      "3": [
        {"s":1,"to":"X3","why":"how pinned host memory pools work"}
      ],
      "4": [
        {"s":1,"to":"H2","why":"why decode work is weight bytes ÷ bandwidth"},
        {"s":1,"to":"D1","why":"how TP=8 splits weights across GPUs"},
        {"s":2,"to":"H8","why":"when host work makes decode CPU-bound"}
      ],
      "5": [
        {"to":"K4","why":"how fusing kernels cuts launch count"}
      ],
      "6": [
        {"s":1,"to":"H7","why":"how nsys shows gaps between kernels"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","why":"what a block table holds"}
      ],
      "4": [
        {"to":"H8","why":"how engines hide the sampled-ID sync"}
      ],
      "7": [
        {"to":"H6","frame":6,"why":"why engines capture bucketed batch sizes"}
      ]
    }
  },
  "H7": {
    frames: {
      "0": [
        {"s":0,"to":"H2","why":"how the 209 tok/s ceiling is derived"},
        {"s":2,"to":"H6","why":"how CUDA graphs remove launch gaps"},
        {"s":2,"to":"H8","why":"where Python host overhead comes from"}
      ],
      "3": [
        {"s":2,"to":"H8","why":"how to overlap CPU prep with GPU work"}
      ],
      "4": [
        {"s":0,"to":"H1","why":"how to place a kernel on the roofline"},
        {"s":1,"to":"K1","why":"how tiling raises GEMM efficiency"}
      ],
      "6": [
        {"s":0,"to":"H4","why":"how thread blocks map onto 132 SMs"}
      ]
    },
    flow: {
      "0": [
        {"to":"H3","why":"why batch-4 decode costs about 5 ms"}
      ],
      "2": [
        {"to":"S7","why":"what the output processor does per step"}
      ],
      "4": [
        {"to":"X2","why":"how queues hand work between threads"}
      ],
      "5": [
        {"to":"F14","why":"how to check outputs match a reference"}
      ],
      "6": [
        {"to":"H8","why":"how planning overlaps with the GPU step"}
      ]
    }
  },
  "H8": {
    frames: {
      "0": [
        {"s":0,"box":"Schedule","to":"M2","why":"how KV blocks are allocated per request"},
        {"s":2,"box":"Launch","to":"H6","why":"why each kernel launch costs CPU time"},
        {"s":4,"box":"Sample","to":"F7","why":"how temperature and top-p pick tokens"},
        {"s":5,"box":"Detok + stream","to":"S8","why":"how tokens stream to clients as SSE"}
      ],
      "2": [
        {"to":"H2","why":"why GPU decode time is bytes ÷ bandwidth"}
      ],
      "5": [
        {"s":1,"to":"H6","why":"how a CUDA graph replaces 300 launches"},
        {"s":3,"to":"S7","why":"how vLLM V1 splits API and engine"},
        {"s":3,"to":"X6","why":"why the GIL serializes Python threads"}
      ],
      "6": [
        {"s":1,"to":"H7","why":"how to read gaps in an nsys timeline"}
      ]
    },
    flow: {
      "0": [
        {"to":"H6","frame":2,"why":"how a captured graph replays the step"}
      ],
      "2": [
        {"to":"S7","why":"what each engine component does per step"}
      ],
      "6": [
        {"to":"X6","why":"why blocking tokenization stalls the event loop"}
      ]
    }
  },
  "H9": {
    frames: {
      "0": [
        {"s":0,"to":"H2","why":"why HBM bandwidth caps decode speed"}
      ],
      "2": [
        {"s":1,"to":"D2","why":"why ring all-reduce sends 2(n−1)/n of data"}
      ],
      "3": [
        {"s":0,"to":"M1","why":"how big one session's KV gets"}
      ],
      "4": [
        {"box":"Attention","to":"D1","why":"how TP splits heads and FFN columns"},
        {"box":"All-reduce","to":"D2","why":"what an all-reduce does across GPUs"}
      ],
      "5": [
        {"to":"D4","why":"why prefill KV is shipped to decode"}
      ],
      "6": [
        {"s":1,"to":"D6","why":"how MoE tokens move with all-to-all"},
        {"s":1,"to":"M5","why":"how KV is offloaded to CPU and SSD"},
        {"s":1,"to":"D4","why":"how P/D disaggregation transfers KV"}
      ]
    },
    flow: {
      "0": [
        {"to":"D1","why":"how tensor parallel splits a model"}
      ],
      "2": [
        {"to":"D2","why":"how all-reduce sums partial results"}
      ],
      "6": [
        {"to":"D4","why":"how prefill and decode pools hand off KV"}
      ]
    }
  },
  "H10": {
    flow: {
      "0": [
        {"to":"M1","why":"how KV bytes per token are computed"}
      ],
      "1": [
        {"to":"M7","why":"what uses GPU memory besides weights"}
      ],
      "2": [
        {"to":"H2","why":"why decode time is weight bytes ÷ bandwidth"}
      ],
      "3": [
        {"to":"Q2","why":"why FP8 W8A8 needs FP8 tensor cores"}
      ],
      "4": [
        {"to":"H3","why":"how batch size trades per-user speed"}
      ],
      "5": [
        {"to":"P5","why":"how cost per million tokens is computed"}
      ]
    }
  },
  "S1": {
    frames: {
      "0": [
        {"s":1,"box":"Tokenize","to":"F2","why":"how text becomes token IDs"},
        {"s":3,"box":"Schedule + prefill","to":"M2","why":"how KV blocks are allocated on demand"},
        {"s":5,"box":"Stream","to":"S8","why":"how tokens stream back as SSE chunks"}
      ],
      "1": [
        {"s":2,"to":"M4","why":"how preempted requests are recomputed"}
      ],
      "2": [
        {"s":1,"to":"M3","why":"how prefix-cache hits reuse KV blocks"},
        {"to":"S3","why":"how chunked prefill advances the counter"},
        {"to":"S6","why":"how speculation computes several tokens"}
      ],
      "3": [
        {"s":0,"to":"F6","why":"why prefill is compute-bound"},
        {"s":1,"to":"F8","why":"how TTFT, TPOT and E2E are defined"}
      ],
      "4": [
        {"s":0,"to":"M2","why":"why KV is stored in 16-token blocks"}
      ],
      "5": [
        {"to":"S6","why":"how speculative decoding cuts TPOT"}
      ]
    },
    flow: {
      "1": [
        {"to":"S4","why":"how admission checks queue and KV room"}
      ],
      "2": [
        {"to":"S3","why":"how the per-step token budget works"}
      ],
      "3": [
        {"to":"F1","frame":4,"why":"how the LM head turns hidden rows into logits"}
      ],
      "7": [
        {"to":"S8","why":"how finish_reason reaches the client"}
      ]
    }
  },
  "S2": {
    frames: {
      "2": [
        {"to":"M2","why":"how page tables map tokens to KV pages"},
        {"box":"Check growth","to":"S3","why":"how the per-step token budget works"}
      ],
      "5": [
        {"s":0,"to":"H3","why":"why one weight read serves all decodes"},
        {"s":1,"to":"S3","why":"how chunking caps tokens per step"}
      ]
    },
    flow: {
      "1": [
        {"to":"M2","why":"how blocks hold a request's KV rows"}
      ],
      "2": [
        {"to":"S3","why":"how the per-step token budget works"}
      ],
      "3": [
        {"to":"M4","why":"how preemption frees KV blocks"}
      ],
      "4": [
        {"to":"H3","why":"why one weight read serves many sequences"}
      ]
    }
  },
  "S3": {
    frames: {
      "3": [
        {"to":"H2","why":"why a step has a ~5 ms weight-read floor"},
        {"to":"H1","why":"why each prefill token adds compute time"}
      ],
      "6": [
        {"box":"3. New prompts","to":"S4","why":"how admission checks KV before new prompts"},
        {"to":"M7","frame":2,"why":"how batched tokens set activation memory"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","why":"how KV blocks are allocated per request"}
      ],
      "5": [
        {"to":"S1","why":"why the sampled token is processed next tick"}
      ]
    }
  },
  "S4": {
    frames: {
      "0": [
        {"s":2,"to":"S4","frame":2,"why":"why a free-block watermark is kept"}
      ],
      "1": [
        {"to":"M7","why":"how the free KV pool size is derived"},
        {"to":"M2","why":"why KV is counted in 16-token blocks"}
      ],
      "2": [
        {"s":1,"to":"M4","why":"how recompute and swap preemption work"}
      ],
      "3": [
        {"to":"P6","why":"how Little's law sizes capacity"}
      ],
      "6": [
        {"to":"F8","why":"how goodput counts requests meeting SLOs"},
        {"to":"D5","why":"how routers pick a less-loaded replica"}
      ]
    },
    flow: {
      "5": [
        {"to":"M4","why":"how swap and recompute preemption work"}
      ],
      "7": [
        {"to":"P1","why":"how goodput is defined from SLOs"}
      ]
    }
  },
  "S5": {
    frames: {
      "4": [
        {"to":"P7","why":"how per-tenant limits and quotas work"}
      ],
      "5": [
        {"s":1,"to":"S3","why":"how decode-first chunking keeps TPOT stable"}
      ]
    },
    flow: {
      "6": [
        {"to":"S3","why":"why decodes are scheduled before prefill chunks"}
      ]
    }
  },
  "S6": {
    frames: {
      "0": [
        {"s":0,"to":"H2","why":"why batch-1 decode takes ~4.8 ms"},
        {"s":1,"to":"H1","why":"how the ridge point separates regimes"}
      ],
      "1": [
        {"s":1,"to":"S6","frame":5,"why":"what EAGLE, n-gram and MTP drafts are"}
      ],
      "6": [
        {"to":"F7","why":"how temperature flattens token probabilities"}
      ]
    },
    flow: {
      "0": [
        {"to":"S1","why":"why the sampled token is still pending"}
      ],
      "2": [
        {"to":"S3","why":"how the per-step token budget works"},
        {"to":"M2","why":"how blocks are added before a step"}
      ],
      "3": [
        {"to":"F3","why":"how the causal mask limits attention"}
      ],
      "8": [
        {"to":"H3","why":"why large batches leave no spare compute"}
      ]
    }
  },
  "S7": {
    frames: {
      "0": [
        {"s":0,"box":"HTTP client","to":"S8","why":"how the OpenAI-compatible SSE API works"},
        {"s":3,"box":"Scheduler","to":"S3","why":"how the scheduler fills the token budget"},
        {"s":4,"box":"KV cache manager","to":"M2","why":"how fixed-size KV blocks are allocated"},
        {"s":5,"box":"Executor → workers","to":"D1","why":"how TP ranks split the model"},
        {"s":6,"box":"Model runner","to":"H6","why":"why the model runner replays CUDA graphs"}
      ],
      "1": [
        {"to":"X6","why":"why the GIL blocks a single process"}
      ],
      "2": [
        {"s":2,"to":"H8","why":"how overlap hides host work per step"}
      ],
      "3": [
        {"s":0,"to":"M7","why":"how per-GPU KV pool size is derived"},
        {"s":1,"to":"D2","why":"what all-reduce does twice per layer"}
      ],
      "4": [
        {"to":"M3","why":"how RadixAttention reuses shared prefixes"},
        {"to":"S11","why":"how fast grammar masks constrain output"}
      ],
      "6": [
        {"to":"H7","why":"how to find kernel gaps in Nsight Systems"}
      ]
    },
    flow: {
      "2": [
        {"to":"M2","why":"how the block allocator hands out blocks"}
      ],
      "5": [
        {"to":"F1","frame":4,"why":"how the LM head turns hidden rows into logits"}
      ],
      "7": [
        {"to":"M3","why":"how a radix tree indexes cached prefixes"}
      ],
      "8": [
        {"to":"S4","why":"how admission decides who may enter"}
      ]
    }
  },
  "S8": {
    frames: {
      "1": [
        {"box":"Detokenizer","to":"S8","frame":2,"why":"how split UTF-8 bytes are held back"}
      ],
      "2": [
        {"to":"F2","why":"why byte-level tokens can split a character"}
      ],
      "3": [
        {"box":"engine.abort(id)","to":"S7","why":"how the API server talks to EngineCore"},
        {"box":"KV blocks freed","to":"M2","why":"how KV blocks return to the free pool"},
        {"to":"M1","why":"where 128 KiB of KV per token comes from"}
      ],
      "6": [
        {"to":"X6","why":"why one blocking await stalls every stream"}
      ]
    },
    flow: {
      "0": [
        {"to":"S7","why":"how EngineCore hands outputs to the API process"}
      ],
      "2": [
        {"to":"F2","why":"how byte-fallback tokens encode raw bytes"}
      ],
      "5": [
        {"to":"S1","why":"how requests move between lifecycle states"},
        {"to":"H8","why":"why the next GPU step is already in flight"}
      ],
      "6": [
        {"to":"M2","why":"how block tables map and free KV blocks"}
      ]
    }
  },
  "S9": {
    flow: {
      "2": [
        {"to":"H3","why":"why one weight read serves the whole batch"}
      ],
      "3": [
        {"to":"M3","why":"how prefix blocks are hashed and reused"}
      ],
      "5": [
        {"to":"X3","why":"how ref-counted pools pin entries in use"}
      ]
    }
  },
  "S10": {
    frames: {
      "0": [
        {"s":3,"to":"F10","why":"why reasoning traffic is decode-dominated"}
      ],
      "1": [
        {"to":"F6","why":"why prefill is compute-bound and decode memory-bound"}
      ],
      "2": [
        {"to":"M3","why":"how cached prefix blocks are matched"},
        {"to":"D5","why":"how session-affine routing finds the warm cache"}
      ],
      "3": [
        {"to":"D5","why":"how cache-aware routing picks a replica"},
        {"to":"M6","why":"how FP8 KV halves cache memory"},
        {"to":"S6","why":"how speculation speeds up decode"}
      ],
      "4": [
        {"to":"M1","why":"where 128 KiB of KV per token comes from"}
      ],
      "5": [
        {"to":"D4","why":"how prefill and decode run on separate pools"},
        {"to":"S3","why":"how chunked prefill fits the token budget"}
      ],
      "6": [
        {"to":"P2","why":"how to benchmark with realistic traffic"}
      ]
    },
    flow: {
      "3": [
        {"to":"S3","why":"how chunks fit under the per-step token budget"}
      ],
      "4": [
        {"to":"M3","why":"how warm prefix blocks are found and shared"}
      ],
      "5": [
        {"to":"S4","why":"how admission reserves KV headroom"}
      ],
      "7": [
        {"to":"P1","why":"how per-class SLOs and percentiles are set"}
      ]
    }
  },
  "S11": {
    frames: {
      "0": [
        {"box":"Sample","to":"F7","why":"how softmax and sampling pick a token"},
        {"box":"Advance FSM","to":"S11","frame":1,"why":"how a schema compiles into automaton states"}
      ],
      "4": [
        {"to":"H8","why":"how CPU work overlaps the running GPU step"}
      ],
      "6": [
        {"s":1,"to":"S6","why":"how drafts are verified and rolled back"}
      ]
    },
    flow: {
      "6": [
        {"to":"H8","why":"how engines overlap CPU prep with GPU steps"}
      ]
    }
  },
  "Q1": {
    frames: {
      "0": [
        {"to":"H2","why":"why decode speed is bandwidth ÷ weight bytes"},
        {"s":2,"to":"M1","why":"how much KV memory each token needs"},
        {"s":3,"to":"Q3","why":"how per-block scales make FP4 usable"}
      ],
      "4": [
        {"s":2,"to":"Q3","why":"how each small block gets its own scale"}
      ],
      "7": [
        {"to":"Q2","why":"how W8A8 and W4A16 kernels use these formats"},
        {"to":"Q3","why":"how MXFP4 and NVFP4 block scales work"},
        {"to":"Q4","why":"how to check quality after lowering precision"}
      ]
    },
    flow: {
      "0": [
        {"to":"H2","why":"why decode reads every weight per token"}
      ],
      "5": [
        {"to":"Q2","frame":3,"why":"per-tensor vs per-channel vs per-group scales"}
      ],
      "6": [
        {"to":"Q3","why":"how small blocks contain outlier damage"}
      ]
    }
  },
  "Q2": {
    frames: {
      "0": [
        {"to":"H1","why":"how arithmetic intensity and the ridge work"},
        {"to":"H3","why":"why batch size sets decode FLOPs per byte"}
      ],
      "1": [
        {"s":0,"to":"Q2","frame":3,"why":"why scales are kept per group of 128"},
        {"s":3,"box":"BF16 tensor core","to":"H4","why":"what tensor cores compute and how fast"}
      ],
      "2": [
        {"s":0,"box":"Activations","to":"Q1","why":"what E4M3 can represent, max 448"}
      ],
      "5": [
        {"to":"H2","why":"why decode ceiling is bandwidth ÷ bytes"}
      ],
      "6": [
        {"to":"D1","why":"how TP splits weights across GPUs"},
        {"to":"M7","why":"what else besides weights fills GPU memory"}
      ],
      "7": [
        {"to":"S10","why":"why RAG traffic is prefill-heavy"}
      ]
    },
    flow: {
      "2": [
        {"to":"K4","why":"why dequant must be fused into the matmul"}
      ],
      "4": [
        {"to":"H2","why":"why decode speed tracks weight bytes read"}
      ],
      "7": [
        {"to":"F6","why":"why prefill is compute-bound"}
      ],
      "8": [
        {"to":"Q4","why":"how to check quality after quantizing"}
      ]
    }
  },
  "Q3": {
    frames: {
      "0": [
        {"to":"Q1","frame":4,"why":"the 15 values FP4 E2M1 can hold"}
      ],
      "3": [
        {"to":"Q1","frame":2,"why":"the E4M3 bit layout and its 448 max"}
      ],
      "5": [
        {"to":"M1","why":"how KV bytes per token are computed"},
        {"to":"M7","why":"what limits usable GPU memory"}
      ],
      "7": [
        {"to":"Q2","frame":1,"why":"how W4A16 dequantizes to BF16 in-kernel"},
        {"to":"Q4","why":"how to validate 4-bit quality"}
      ]
    },
    flow: {
      "6": [
        {"to":"Q2","frame":1,"why":"how kernels dequantize weights on chip"}
      ],
      "7": [
        {"to":"Q4","why":"how eval slices catch 4-bit regressions"}
      ]
    }
  },
  "Q4": {
    frames: {
      "0": [
        {"box":"Logit diff","to":"F14","why":"how logit diffs against a reference work"},
        {"box":"Canary","to":"P8","why":"how canary rollout and rollback work"}
      ],
      "5": [
        {"to":"F14","why":"why identical BF16 runs still differ slightly"}
      ],
      "6": [
        {"to":"P8","why":"how canary traffic and auto-rollback work"}
      ]
    },
    flow: {
      "6": [
        {"to":"Q5","frame":6,"why":"which layers usually stay in BF16"},
        {"to":"Q2","frame":3,"why":"how smaller groups limit outlier error"}
      ]
    }
  },
  "Q5": {
    frames: {
      "0": [
        {"s":0,"to":"H7","why":"how to profile whether HBM or math limits"},
        {"s":1,"to":"Q2","why":"why weight-only 4-bit speeds decode"},
        {"s":3,"to":"M6","why":"how FP8 KV halves cache bytes"}
      ],
      "1": [
        {"s":2,"to":"Q3","why":"how NVFP4 and MXFP4 block scales work"}
      ],
      "2": [
        {"to":"H1","why":"how the roofline ridge splits two regimes"}
      ],
      "3": [
        {"to":"Q2","frame":4,"why":"how SmoothQuant tames activation outliers"},
        {"to":"Q3","why":"why NVFP4 costs 4.5 bits per weight"}
      ],
      "6": [
        {"s":2,"box":"Attention math","to":"K2","why":"how FlashAttention keeps running max and sum"},
        {"s":3,"box":"KV cache","to":"M6","why":"how K and V are stored in FP8"},
        {"s":4,"box":"MLP","to":"F5","why":"why the FFN holds most parameters"}
      ]
    },
    flow: {
      "3": [
        {"to":"Q5","frame":1,"why":"which GPUs have FP8 tensor cores"}
      ],
      "4": [
        {"to":"M7","why":"what the 90% memory cap must cover"}
      ],
      "6": [
        {"to":"Q4","why":"how eval slices and thresholds are set"}
      ],
      "7": [
        {"to":"Q5","frame":6,"why":"which layers stay high-precision"}
      ]
    }
  },
  "K1": {
    frames: {
      "0": [
        {"to":"H1","why":"how arithmetic intensity compares to the ridge"}
      ],
      "2": [
        {"box":"Shared memory","to":"H4","why":"what shared memory and registers are per SM"}
      ],
      "3": [
        {"to":"K1","frame":4,"why":"how L2 shares loads between CTAs"}
      ],
      "4": [
        {"s":4,"box":"Tensor cores","to":"H4","why":"how tensor-core MMA instructions work"}
      ],
      "6": [
        {"to":"K1","frame":7,"why":"why a partial last wave idles SMs"}
      ],
      "7": [
        {"to":"H5","why":"how bank conflicts and coalescing work"},
        {"to":"K4","why":"what to fuse into the GEMM epilogue"}
      ]
    },
    flow: {
      "6": [
        {"to":"H3","why":"how batching reuses each weight read"}
      ]
    }
  },
  "K2": {
    frames: {
      "0": [
        {"s":2,"box":"softmax","to":"F3","why":"how scaled scores become attention weights"}
      ],
      "1": [
        {"to":"H4","why":"how shared memory and SMs are organized"}
      ],
      "3": [
        {"s":1,"box":"Load Kⱼ, Vⱼ","to":"K1","frame":5,"why":"how double buffering hides tile loads"},
        {"s":3,"box":"m, l update","to":"K2","frame":2,"why":"online softmax rescaling worked by hand"}
      ],
      "6": [
        {"to":"K3","why":"how decode kernels split the KV sequence"},
        {"to":"H7","why":"how Nsight measures achieved TFLOP/s"}
      ]
    },
    flow: {
      "4": [
        {"to":"F3","why":"the same attention with plain softmax"}
      ],
      "6": [
        {"to":"K3","why":"how decode kernels read the KV cache"}
      ]
    }
  },
  "K3": {
    flow: {
      "1": [
        {"to":"M2","why":"how block tables map pages to blocks"}
      ],
      "2": [
        {"to":"K2","frame":2,"why":"how online softmax merges tiles"}
      ],
      "7": [
        {"to":"M1","why":"where 128 KiB of KV per token comes from"}
      ]
    }
  },
  "K4": {
    frames: {
      "0": [
        {"box":"RMSNorm","to":"F5","why":"what RMSNorm does inside each block"},
        {"box":"quant FP8","to":"Q2","frame":2,"why":"why activations are quantized to FP8"}
      ],
      "2": [
        {"to":"H6","why":"what kernel launch overhead costs"}
      ],
      "3": [
        {"to":"H6","why":"how CUDA Graphs remove launch overhead"}
      ],
      "5": [
        {"to":"K7","why":"how Inductor generates fused Triton kernels"},
        {"to":"H4","why":"what occupancy is and why it matters"},
        {"to":"K1","frame":7,"why":"how a GEMM epilogue writes C once"}
      ]
    },
    flow: {
      "0": [
        {"to":"F5","why":"where residual add and RMSNorm sit"}
      ],
      "5": [
        {"to":"F14","why":"why reordered float math differs slightly"}
      ],
      "6": [
        {"to":"H6","why":"how CUDA Graphs replay launches cheaply"}
      ]
    }
  },
  "K5": {
    frames: {
      "0": [
        {"to":"K6","why":"how CUTLASS templates build hard kernels"},
        {"to":"K7","why":"how torch.compile generates Triton kernels"},
        {"s":2,"box":"TritonGPU IR","to":"K1","frame":5,"why":"how pipeline stages hide tile loads"}
      ],
      "3": [
        {"s":3,"to":"K4","why":"why unfused ops cost extra HBM trips"}
      ],
      "4": [
        {"to":"K1","why":"what BM, BN and BK tile sizes control"},
        {"to":"H4","why":"how shared memory use limits occupancy"}
      ],
      "5": [
        {"to":"K1","frame":7,"why":"why a partial last wave idles SMs"}
      ]
    },
    flow: {
      "0": [
        {"to":"K4","why":"the fused add+RMSNorm op being written"}
      ],
      "5": [
        {"to":"H6","why":"what per-launch CPU overhead costs"}
      ]
    }
  },
  "K6": {
    flow: {
      "0": [
        {"to":"K1","why":"how tile shapes create data reuse"}
      ],
      "2": [
        {"to":"O1","why":"why kernels must target the GPU arch"}
      ],
      "3": [
        {"to":"K1","frame":5,"why":"how double buffering overlaps copy and math"}
      ],
      "4": [
        {"to":"K4","why":"why separate epilogue kernels re-read C"}
      ],
      "5": [
        {"to":"K8","why":"how C++ ops are exposed and launched"}
      ],
      "6": [
        {"to":"Q2","frame":1,"why":"how INT4 weights dequantize inside GEMMs"},
        {"to":"F9","why":"why MoE needs per-expert grouped matmuls"}
      ]
    }
  },
  "K7": {
    flow: {
      "1": [
        {"to":"X7","why":"why .item() forces a GPU sync"}
      ],
      "2": [
        {"to":"K4","why":"why fusing elementwise ops saves traffic"},
        {"to":"K5","why":"how Triton kernels are written"}
      ],
      "5": [
        {"to":"H6","why":"how CUDA Graphs replay a recorded step"},
        {"to":"M7","why":"how graph buffers consume GPU memory"}
      ],
      "6": [
        {"to":"O4","why":"what adds up in replica time-to-ready"}
      ]
    }
  },
  "K8": {
    frames: {
      "0": [
        {"box":"Dispatcher","to":"X7","why":"how the PyTorch dispatcher routes each op"}
      ],
      "3": [
        {"to":"H6","why":"how streams and graph capture work"}
      ],
      "4": [
        {"to":"X6","why":"how the GIL blocks other Python threads"}
      ],
      "5": [
        {"to":"H2","why":"why decode GPU time is weights ÷ bandwidth"},
        {"to":"K4","why":"how fusion cuts the number of ops"},
        {"to":"H6","why":"how CUDA Graphs replace per-op launches"}
      ],
      "6": [
        {"to":"X7","why":"why .item() and .cpu() force a sync"}
      ],
      "7": [
        {"to":"K7","why":"what causes graph breaks in torch.compile"}
      ]
    },
    flow: {
      "0": [
        {"to":"K3","why":"how paged attention walks block tables"}
      ],
      "4": [
        {"to":"X7","why":"how the caching allocator reuses memory"}
      ],
      "5": [
        {"to":"H8","why":"how engines overlap CPU planning with GPU"}
      ],
      "6": [
        {"to":"K4","why":"how fusion cuts ops per token"},
        {"to":"K7","why":"how torch.compile fuses and captures ops"}
      ]
    }
  },
  "D1": {
    frames: {
      "0": [
        {"to":"M7","why":"why only ~90% of HBM is usable"}
      ],
      "1": [
        {"to":"D5","why":"how routers pick replicas by cache and load"}
      ],
      "2": [
        {"s":4,"to":"D2","why":"how ring all-reduce sums the partials"}
      ],
      "4": [
        {"s":0,"box":"router","to":"F9","why":"how a router picks top-k experts"},
        {"s":0,"box":"all-to-all","to":"D2","frame":6,"why":"how all-to-all dispatch moves tokens"},
        {"s":0,"to":"D6","why":"why hot experts set the step time"},
        {"s":1,"to":"D9","why":"how ring attention and zig-zag balance work"}
      ],
      "5": [
        {"to":"H9","why":"how NVLink compares with PCIe and InfiniBand"},
        {"to":"D3","why":"how to combine TP, PP and DP sizes"}
      ],
      "6": [
        {"to":"D2","frame":5,"why":"how all-reduce time scales with size"}
      ],
      "7": [
        {"to":"D2","frame":7,"why":"why small all-reduces are latency-bound"}
      ]
    },
    flow: {
      "3": [
        {"to":"H9","why":"how fast NVLink is vs other links"},
        {"to":"D2","why":"how row splits need one all-reduce"}
      ],
      "6": [
        {"to":"D6","why":"how expert parallelism serves MoE"},
        {"to":"D9","why":"how context parallelism splits long prompts"}
      ]
    }
  },
  "D2": {
    frames: {
      "0": [
        {"s":0,"to":"D1","frame":2,"why":"how TP's row split creates partial sums"},
        {"s":3,"to":"D6","why":"how MoE dispatch and combine use EP"}
      ],
      "4": [
        {"to":"H9","why":"how fast NVLink is vs PCIe and InfiniBand"},
        {"to":"H2","why":"why weight reads set the decode floor"}
      ],
      "6": [
        {"to":"F9","why":"how routers send tokens to top-k experts"},
        {"to":"D6","why":"how hot experts are rebalanced (EPLB)"}
      ],
      "7": [
        {"to":"D3","why":"why TP is kept as small as fits"}
      ]
    },
    flow: {
      "0": [
        {"to":"D1","frame":2,"why":"column then row split in one MLP"}
      ],
      "1": [
        {"to":"H9","why":"how fast NVLink links GPUs"}
      ],
      "3": [
        {"to":"D6","why":"how all-to-all serves expert parallelism"}
      ],
      "4": [
        {"to":"D8","why":"how a stuck rank stalls a TP group"}
      ],
      "5": [
        {"to":"F5","why":"where attention and FFN sit in a block"}
      ],
      "6": [
        {"to":"D1","frame":1,"why":"why DP replicas never communicate"}
      ]
    }
  },
  "D3": {
    frames: {
      "0": [
        {"s":1,"box":"Fit → TP","to":"D1","frame":2,"why":"how TP splits each weight matrix across GPUs"},
        {"s":1,"to":"H9","frame":4,"why":"why tensor parallelism stays inside one node"},
        {"s":4,"box":"+ prefill load","to":"F6","frame":1,"why":"why each token costs 2 FLOPs per weight"}
      ],
      "1": [
        {"to":"M7","frame":3,"why":"why only ~90% of GPU memory is usable"}
      ],
      "2": [
        {"to":"F8","frame":1,"why":"how request lifetime E2E is computed from TTFT, TPOT"}
      ],
      "3": [
        {"s":0,"to":"M1","why":"how KV bytes per token are computed"},
        {"s":2,"to":"H2","frame":4,"why":"why decode steps slow as KV reads grow"},
        {"s":2,"to":"M4","why":"what preemption does when KV blocks run out"}
      ],
      "4": [
        {"to":"F6","frame":3,"why":"how prefill time follows from FLOPs ÷ peak"}
      ],
      "6": [
        {"to":"D2","frame":3,"why":"bytes each GPU sends per all-reduce"},
        {"to":"D8","why":"why one dead GPU stops its whole TP group"}
      ]
    },
    flow: {
      "1": [
        {"to":"M7","frame":1,"why":"how the engine profiles memory and sizes KV"},
        {"to":"H6","frame":2,"why":"what CUDA graphs capture and replay"}
      ],
      "2": [
        {"to":"F4","why":"why GQA leaves only 8 KV heads"}
      ],
      "3": [
        {"to":"M2","frame":1,"why":"why KV lives in fixed 16-token blocks"}
      ],
      "5": [
        {"to":"M4","frame":1,"why":"recompute vs swap when the KV pool is full"}
      ],
      "8": [
        {"to":"D1","frame":2,"why":"how TP splits heads and weights across GPUs"}
      ]
    }
  },
  "D4": {
    frames: {
      "0": [
        {"s":1,"to":"H9","frame":3,"why":"transfer time = latency + bytes ÷ bandwidth"}
      ],
      "1": [
        {"s":1,"box":"Router","to":"D5","frame":3,"why":"how routers score replicas by cache and load"},
        {"s":2,"box":"Prefill pool","to":"F6","why":"why prefill is compute-bound, decode memory-bound"},
        {"s":3,"box":"KV transfer","to":"H9","why":"how RDMA lets the NIC read GPU memory"},
        {"s":5,"to":"D7","frame":6,"why":"scaling prefill and decode pools on own signals"}
      ],
      "2": [
        {"s":1,"to":"F6","frame":3,"why":"how prefill time follows from FLOPs ÷ peak"},
        {"s":2,"to":"H9","frame":0,"why":"the NVLink, PCIe and InfiniBand bandwidth ladder"}
      ],
      "4": [
        {"to":"H1","frame":2,"why":"how the ridge point splits memory and compute bound"},
        {"to":"H3","frame":1,"why":"why decode arithmetic intensity ≈ batch size"}
      ],
      "7": [
        {"to":"S3","frame":2,"why":"how chunked prefill removes the TPOT spike"},
        {"to":"P1","frame":4,"why":"what goodput counts and why it beats throughput"}
      ]
    },
    flow: {
      "0": [
        {"to":"S3","frame":2,"why":"how chunked prefill softens decode stalls"}
      ],
      "2": [
        {"to":"M2","frame":1,"why":"how KV blocks and block tables work"}
      ],
      "3": [
        {"to":"S1","why":"what a request's state tracks through its life"}
      ],
      "4": [
        {"to":"H9","why":"how RDMA moves GPU memory without the CPU"}
      ]
    }
  },
  "D5": {
    frames: {
      "0": [
        {"to":"M3","frame":0,"why":"why a shared prefix means reusable KV"}
      ],
      "2": [
        {"s":0,"to":"F6","frame":1,"why":"why each token costs 2 FLOPs per weight"}
      ],
      "6": [
        {"box":"Prefix index","to":"M3","frame":1,"why":"how chained block hashes identify a prefix"}
      ]
    },
    flow: {
      "1": [
        {"to":"M3","frame":1,"why":"how chained per-block hashes are computed"}
      ],
      "3": [
        {"to":"M3","frame":3,"why":"refcounts that pin idle cached blocks"},
        {"to":"M2","frame":1,"why":"how a block table maps a request's KV"}
      ]
    }
  },
  "D6": {
    frames: {
      "0": [
        {"to":"F9","frame":0,"why":"how one FFN becomes many expert FFNs"}
      ],
      "1": [
        {"s":1,"box":"Router","to":"F9","frame":1,"why":"how the router picks top-k experts per token"},
        {"s":2,"box":"All-to-all","to":"D2","frame":6,"why":"how all-to-all sends distinct slices to peers"}
      ],
      "5": [
        {"s":1,"to":"H9","frame":6,"why":"which traffic belongs on NVLink vs InfiniBand"}
      ]
    },
    flow: {
      "1": [
        {"to":"F9","frame":1,"why":"how the gate scores and picks experts"}
      ],
      "2": [
        {"to":"D2","frame":6,"why":"how all-to-all exchanges data with every peer"}
      ],
      "6": [
        {"to":"F9","frame":4,"why":"why small decode batches still touch many experts"}
      ]
    }
  },
  "D7": {
    frames: {
      "1": [
        {"box":"Engine metrics","to":"P3","frame":1,"why":"which engine metrics expose queue and KV use"},
        {"to":"M4","frame":0,"why":"why a full KV pool triggers preemptions"},
        {"to":"P2","frame":3,"why":"how to measure tok/s per replica at the SLO"}
      ],
      "2": [
        {"to":"O4","frame":0,"why":"each stage of a new replica's time-to-ready"}
      ],
      "3": [
        {"s":1,"to":"O4","frame":3,"why":"fixes that shrink each cold-start stage"}
      ],
      "6": [
        {"box":"Prefill pool","to":"D4","frame":4,"why":"why prefill and decode pools tune differently"},
        {"box":"Decode pool","to":"P6","frame":1,"why":"how Little's law counts sessions in flight"}
      ]
    },
    flow: {
      "0": [
        {"to":"P3","frame":2,"why":"counters, gauges and histograms on /metrics"}
      ],
      "1": [
        {"to":"S4","frame":1,"why":"the KV check before admitting a request"}
      ],
      "5": [
        {"to":"M7","frame":1,"why":"how the engine profiles memory and sizes KV"},
        {"to":"H6","frame":2,"why":"what CUDA graph capture records and replays"}
      ],
      "6": [
        {"to":"S4","frame":0,"why":"queue caps and early 429/503 rejection"}
      ],
      "7": [
        {"to":"P4","frame":4,"why":"how readiness probes gate traffic to a pod"}
      ]
    }
  },
  "D8": {
    flow: {
      "0": [
        {"to":"D1","frame":2,"why":"how TP splits weights and KV across GPUs"}
      ],
      "2": [
        {"to":"D2","why":"the collectives TP ranks block on each layer"},
        {"to":"P4","frame":4,"why":"how health and liveness probes detect failure"}
      ],
      "4": [
        {"to":"M4","frame":1,"why":"what recomputing lost KV costs vs swapping"}
      ],
      "6": [
        {"to":"P6","frame":3,"why":"why N+1 replicas survive a failure at peak"}
      ]
    }
  },
  "D9": {
    flow: {
      "0": [
        {"to":"M1","frame":2,"why":"why Llama-3-8B needs 128 KiB KV per token"}
      ],
      "2": [
        {"to":"D2","frame":1,"why":"why ring patterns avoid one hot link"}
      ],
      "3": [
        {"to":"K2","frame":2,"why":"how online softmax rescales partial results"}
      ],
      "4": [
        {"to":"F3","why":"how the causal mask limits visible keys"}
      ],
      "6": [
        {"to":"K3","why":"how split-KV decode partials are merged"}
      ]
    }
  },
  "P1": {
    frames: {
      "2": [
        {"s":0,"box":"Metric","to":"F8","frame":0,"why":"what TTFT, TPOT and E2E each measure"}
      ],
      "4": [
        {"s":1,"to":"F8","frame":3,"why":"why bigger batches slow every user's TPOT"}
      ],
      "5": [
        {"to":"S4","frame":4,"why":"why waiting explodes as load nears 100%"}
      ],
      "6": [
        {"s":1,"to":"P3","frame":2,"why":"how histograms yield mergeable percentiles"}
      ]
    },
    flow: {
      "1": [
        {"to":"S7","why":"how API, scheduler and workers hand off"}
      ],
      "6": [
        {"to":"F6","frame":6,"why":"why a long prefill stalls running decodes"}
      ],
      "7": [
        {"to":"S3","frame":0,"why":"how the per-step token budget is packed"}
      ]
    }
  },
  "P2": {
    frames: {
      "1": [
        {"s":1,"box":"Warm-up","to":"H6","frame":2,"why":"what CUDA graph capture does on first steps"}
      ],
      "3": [
        {"s":1,"to":"S4","frame":4,"why":"why latency grows like 1/(1 − ρ)"},
        {"s":2,"to":"P1","frame":4,"why":"what goodput counts and why it beats throughput"}
      ],
      "6": [
        {"to":"P5","frame":6,"why":"why cost must use throughput at the SLO"}
      ]
    },
    flow: {
      "2": [
        {"to":"M3","frame":0,"why":"how identical prefixes skip prefill"}
      ],
      "3": [
        {"to":"H8","why":"how CPU contention starves the GPU loop"}
      ],
      "4": [
        {"to":"S1","why":"how requests move from WAITING to RUNNING"}
      ]
    }
  },
  "P3": {
    frames: {
      "1": [
        {"s":2,"to":"M4","frame":0,"why":"why a full KV pool forces preemptions"},
        {"s":3,"box":"Prefill","to":"M3","frame":2,"why":"how prefix lookup finds cached blocks"}
      ],
      "3": [
        {"s":2,"to":"S3","frame":2,"why":"how chunked prefill removes long-prompt stalls"},
        {"s":2,"to":"D4","frame":0,"why":"how a separate prefill pool isolates decode"}
      ],
      "6": [
        {"to":"P1","frame":3,"why":"what an error budget is and how it drains"}
      ]
    },
    flow: {
      "6": [
        {"to":"D5","frame":3,"why":"how routers weigh cache locality against load"}
      ]
    }
  },
  "P4": {
    frames: {
      "0": [
        {"s":2,"to":"O1","frame":1,"why":"which host driver supports which CUDA version"}
      ],
      "1": [
        {"s":1,"to":"H9","frame":1,"why":"how NVSwitch links all 8 GPUs in a node"},
        {"s":3,"to":"D3","frame":1,"why":"why 70B BF16 needs TP=4 on H100"}
      ],
      "3": [
        {"s":1,"to":"O4","frame":3,"why":"fixes that shrink each cold-start stage"}
      ],
      "6": [
        {"to":"O2","frame":4,"why":"why NCCL workers need a large /dev/shm"},
        {"to":"O3","frame":3,"why":"how MIG slices differ from time-slicing"},
        {"to":"H9","frame":4,"why":"why tensor parallelism stays inside one node"}
      ]
    },
    flow: {
      "3": [
        {"to":"O2","frame":3,"why":"how the toolkit injects driver libs at run"}
      ],
      "4": [
        {"to":"M7","frame":1,"why":"how the engine sizes its own KV pool"}
      ],
      "5": [
        {"to":"H6","frame":2,"why":"what CUDA graph capture records and replays"}
      ]
    }
  },
  "P5": {
    frames: {
      "0": [
        {"s":2,"to":"P1","frame":4,"why":"goodput: throughput that meets the SLO"}
      ],
      "1": [
        {"s":0,"to":"H2","frame":1,"why":"decode ceiling = bandwidth ÷ bytes per step"},
        {"s":3,"to":"H3","frame":3,"why":"throughput vs per-user speed as batch grows"}
      ],
      "3": [
        {"s":0,"to":"F6","frame":1,"why":"why prefill is compute-bound, decode memory-bound"}
      ],
      "6": [
        {"s":1,"to":"Q2","frame":2,"why":"why FP8 W8A8 speeds prefill and decode"},
        {"s":2,"to":"M3","frame":4,"why":"how much prefill a cached prefix saves"},
        {"s":3,"to":"S6","why":"how speculative decoding multiplies tokens/s"}
      ]
    },
    flow: {
      "2": [
        {"to":"H3","frame":0,"why":"why one weight read serves the whole batch"}
      ],
      "5": [
        {"to":"Q4","why":"how to check quality after quantizing"}
      ]
    }
  },
  "P6": {
    frames: {
      "0": [
        {"s":1,"to":"P1","frame":5,"why":"why p99 explodes as load nears capacity"},
        {"s":2,"to":"P5","frame":2,"why":"how idle capacity raises the real $/M tokens"}
      ],
      "1": [
        {"to":"M1","frame":4,"why":"how KV grows with every session's tokens"}
      ],
      "2": [
        {"s":0,"to":"M1","frame":2,"why":"how per-session KV size is computed"},
        {"s":1,"to":"M6","why":"how FP8 KV halves memory per token"},
        {"s":1,"to":"F4","why":"how GQA shrinks KV with fewer KV heads"}
      ],
      "3": [
        {"s":1,"to":"P4","frame":3,"why":"why a new pod takes minutes to serve"}
      ],
      "4": [
        {"s":1,"box":"÷ rate at SLO","to":"P2","frame":3,"why":"how to find tok/s at the SLO knee"}
      ],
      "6": [
        {"to":"D7","frame":1,"why":"which signals autoscalers should scale on"}
      ]
    },
    flow: {
      "1": [
        {"to":"D1","frame":2,"why":"how TP splits layers and all-reduces"}
      ],
      "2": [
        {"to":"P2","frame":5,"why":"how a QPS sweep finds max QPS under SLO"}
      ]
    }
  },
  "P7": {
    flow: {
      "1": [
        {"to":"D8","why":"how failures are detected and requests retried"}
      ],
      "2": [
        {"to":"M4","frame":1,"why":"what re-prefilling lost KV costs"}
      ],
      "3": [
        {"to":"S4","frame":0,"why":"queue caps and early 429 rejection"}
      ],
      "4": [
        {"to":"S5","frame":4,"why":"per-tenant fair share inside the scheduler"},
        {"to":"S3","frame":0,"why":"what the per-step token budget is"}
      ],
      "5": [
        {"to":"O4","frame":0,"why":"each stage of a replica's time-to-ready"}
      ]
    }
  },
  "P8": {
    flow: {
      "0": [
        {"to":"Q2","frame":2,"why":"what FP8 weights change in the GEMMs"}
      ],
      "1": [
        {"to":"P6","frame":3,"why":"why a spare replica covers a drained one"}
      ],
      "3": [
        {"to":"P1","frame":1,"why":"why p99 needs at least ~100 samples"},
        {"to":"Q4","why":"which quality evals gate a new model"}
      ],
      "5": [
        {"to":"P6","frame":1,"why":"how Little's law counts requests in flight"}
      ]
    }
  },
  "E1": {
    flow: {
      "2": [
        {"to":"M1","frame":1,"why":"what K and V one token stores per layer"}
      ],
      "3": [
        {"to":"H2","frame":1,"why":"decode ceiling = bandwidth ÷ bytes per step"}
      ],
      "4": [
        {"to":"H8","why":"how per-step CPU work starves the GPU"}
      ]
    }
  },
  "E2": {
    flow: {
      "0": [
        {"to":"F11","why":"what GGUF and safetensors files contain"}
      ],
      "1": [
        {"to":"O4","frame":4,"why":"how mmap'd weights load lazily from disk"}
      ],
      "3": [
        {"to":"E3","why":"how 112 KiB of KV per token is derived"}
      ],
      "4": [
        {"to":"K4","why":"why fusing layers saves memory round trips"}
      ],
      "5": [
        {"to":"H2","frame":0,"why":"why every token reads every weight"}
      ]
    }
  },
  "E3": {
    flow: {
      "1": [
        {"to":"F4","why":"why GQA leaves only 8 KV heads"}
      ],
      "3": [
        {"to":"M6","frame":0,"why":"how 8-bit KV halves bytes per token"}
      ],
      "4": [
        {"to":"M2","frame":1,"why":"how paged KV allocates fixed-size blocks"}
      ],
      "6": [
        {"to":"X3","why":"the KV pool as a free-list allocator"}
      ]
    }
  },
  "E4": {
    flow: {
      "0": [
        {"to":"H2","why":"why decode speed follows memory bandwidth"}
      ],
      "1": [
        {"to":"E1","why":"the edge decode ceiling from bus bandwidth"}
      ],
      "3": [
        {"to":"F6","why":"why prefill is compute-bound, decode memory-bound"}
      ]
    }
  },
  "A1": {
    frames: {
      "0": [
        {"s":2,"box":"Tool call","to":"F7","frame":4,"why":"how illegal tokens are masked to force JSON"}
      ],
      "1": [
        {"s":4,"to":"M3","frame":1,"why":"how block hash chains detect the reused prefix"}
      ],
      "2": [
        {"s":1,"to":"M1","frame":2,"why":"where 128 KiB of KV per token comes from"}
      ],
      "3": [
        {"s":2,"to":"F6","frame":3,"why":"how prefill time follows from FLOPs and MFU"}
      ],
      "4": [
        {"s":0,"to":"M7","frame":3,"why":"how the usable HBM share is chosen"},
        {"to":"M5","frame":2,"why":"when offloading KV beats re-prefilling it"},
        {"s":1,"to":"M4","frame":1,"why":"how the engine preempts when KV runs out"}
      ],
      "6": [
        {"box":"Router","to":"D5","frame":1,"why":"how prefix-aware routing follows the cache"},
        {"box":"Tool pause","to":"M5","frame":0,"why":"keeping idle KV in CPU or NVMe tiers"},
        {"to":"S11","frame":4,"why":"why grammar masks must not slow TPOT"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","frame":1,"why":"why KV lives in fixed 16-token blocks"}
      ],
      "2": [
        {"to":"S2","frame":1,"why":"how freed batch slots are refilled every step"}
      ],
      "3": [
        {"to":"M3","frame":3,"why":"refcounts and LRU eviction of cached blocks"}
      ],
      "4": [
        {"to":"M3","frame":1,"why":"how full blocks are hashed into a chain"}
      ]
    }
  },
  "A2": {
    frames: {
      "2": [
        {"s":0,"to":"F6","frame":3,"why":"how prefill time follows from FLOPs and MFU"}
      ],
      "3": [
        {"to":"M3","frame":2,"why":"why lookup stops at the first mismatched block"}
      ],
      "4": [
        {"to":"M1","frame":2,"why":"where 128 KiB of KV per token comes from"}
      ],
      "7": [
        {"to":"D5","frame":1,"why":"how prefix-aware routing follows the cache"},
        {"to":"S3","frame":2,"why":"why chunked prefill removes the TPOT spike"},
        {"to":"Q2","frame":2,"why":"why FP8 W8A8 speeds compute-bound prefill"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","frame":1,"why":"why KV lives in fixed 16-token blocks"}
      ],
      "3": [
        {"to":"M1","frame":2,"why":"where 128 KiB of KV per token comes from"}
      ],
      "4": [
        {"to":"S3","frame":1,"why":"how decodes and prefill chunks share a budget"}
      ],
      "5": [
        {"to":"M3","frame":1,"why":"how chained block hashes find a shared prefix"}
      ]
    }
  },
  "A3": {
    flow: {
      "1": [
        {"to":"X6","frame":2,"why":"why blocking work stalls every stream"}
      ],
      "3": [
        {"to":"S3","frame":0,"why":"how the per-step token budget is packed"},
        {"to":"M2","frame":1,"why":"why KV is allocated in 16-token blocks"}
      ],
      "4": [
        {"to":"H6","frame":3,"why":"why async copies need pinned host memory"}
      ],
      "8": [
        {"to":"M1","frame":2,"why":"where 128 KiB of KV per token comes from"}
      ],
      "11": [
        {"to":"M3","frame":1,"why":"how block hashes key a cached prefix"}
      ]
    }
  },
  "A4": {
    flow: {
      "1": [
        {"to":"M4","frame":1,"why":"how recompute preemption evicts a request"}
      ],
      "3": [
        {"to":"S3","frame":2,"why":"why chunked prefill removes the TPOT spike"}
      ],
      "4": [
        {"to":"F14","frame":0,"why":"how golden-reference output tests catch bugs"},
        {"to":"S1","frame":2,"why":"how num_computed_tokens tracks chunk progress"}
      ],
      "5": [
        {"to":"P2","frame":1,"why":"what makes a benchmark run trustworthy"}
      ]
    }
  },
  "A5": {
    flow: {
      "1": [
        {"to":"M2","frame":1,"why":"why KV lives in fixed 16-token blocks"}
      ],
      "2": [
        {"to":"M3","frame":3,"why":"refcounts and LRU eviction of cached blocks"}
      ],
      "5": [
        {"to":"M3","frame":1,"why":"why only full blocks get a prefix hash"}
      ]
    }
  },
  "X1": {
    frames: {
      "4": [
        {"to":"H6","frame":3,"why":"how streams order and overlap GPU work"}
      ],
      "5": [
        {"to":"X7","frame":4,"why":"how PyTorch's caching allocator reuses blocks"},
        {"to":"X3","why":"how a fixed-size free-list pool works"},
        {"to":"M2","frame":2,"why":"how the KV pool hands out blocks on demand"}
      ],
      "7": [
        {"box":"cudaX(...)","to":"X7","frame":0,"why":"why CUDA calls return before the GPU runs"},
        {"box":"catch at boundary","to":"K8","frame":0,"why":"how a call crosses Python, C++ and CUDA"}
      ]
    },
    flow: {
      "0": [
        {"to":"M2","frame":2,"why":"how KV blocks are allocated and freed"}
      ],
      "3": [
        {"to":"X3","why":"how the free-list block allocator works"}
      ],
      "5": [
        {"to":"M7","frame":1,"why":"how the KV pool size is set at startup"}
      ],
      "6": [
        {"to":"M3","frame":3,"why":"how shared prefix blocks are refcounted"}
      ],
      "7": [
        {"to":"H6","frame":3,"why":"how streams and events order GPU work"}
      ]
    }
  },
  "X2": {
    frames: {
      "0": [
        {"s":1,"box":"API threads ×N","to":"X6","frame":1,"why":"how one asyncio loop serves many streams"},
        {"s":3,"box":"Engine loop ×1","to":"S7","frame":2,"why":"what one EngineCore iteration does"},
        {"s":5,"box":"Streamers","to":"S8","frame":6,"why":"why slow clients must not block the engine"}
      ],
      "1": [
        {"s":1,"to":"S4","frame":0,"why":"how admission gates shed load before the GPU"}
      ],
      "7": [
        {"to":"X4","why":"how TSan finds data races in CI"},
        {"to":"P3","frame":1,"why":"which queue metrics an engine should export"}
      ]
    },
    flow: {
      "2": [
        {"to":"S2","frame":2,"why":"what changes inside one engine step"}
      ],
      "5": [
        {"to":"X4","why":"how TSan reports this cross-thread race"}
      ],
      "7": [
        {"to":"S8","frame":6,"why":"why slow clients must not block the engine"}
      ]
    }
  },
  "X3": {
    flow: {
      "0": [
        {"to":"X1","frame":5,"why":"what per-step allocation churn costs"}
      ],
      "1": [
        {"to":"M7","frame":1,"why":"how weights and activations shrink the KV pool"},
        {"to":"M1","frame":2,"why":"where 128 KiB of KV per token comes from"}
      ],
      "6": [
        {"to":"X7","frame":4,"why":"reserved vs allocated in PyTorch's allocator"}
      ],
      "7": [
        {"to":"M4","frame":1,"why":"recompute vs swap when the pool is empty"},
        {"to":"S4","frame":1,"why":"the KV admission check with real numbers"}
      ]
    }
  },
  "X4": {
    flow: {
      "1": [
        {"to":"X3","why":"how the free-list block allocator works"}
      ],
      "4": [
        {"to":"X2","frame":0,"why":"why one engine thread owns all request state"}
      ],
      "5": [
        {"to":"M2","frame":3,"why":"how token positions map to block slots"}
      ]
    }
  },
  "X5": {
    flow: {
      "0": [
        {"to":"S5","frame":1,"why":"which policies decide who runs next"}
      ],
      "2": [
        {"to":"S3","frame":1,"why":"how decodes and prefill chunks share a budget"}
      ]
    }
  },
  "X6": {
    frames: {
      "0": [
        {"s":1,"box":"API process","to":"S8","frame":1,"why":"what an SSE chunk looks like on the wire"},
        {"s":2,"box":"ZMQ / shm","to":"S7","frame":1,"why":"why vLLM splits API and engine processes"},
        {"s":3,"box":"Engine-core process","to":"H8","frame":1,"why":"how CPU stalls leave the GPU idle"}
      ],
      "4": [
        {"to":"S8","frame":2,"why":"how incremental detokenization works"}
      ],
      "5": [
        {"to":"S4","frame":4,"why":"why waiting explodes near 100% utilization"}
      ],
      "7": [
        {"box":"engine.abort(id)","to":"S8","frame":3,"why":"how abort frees KV when a client leaves"}
      ]
    },
    flow: {
      "6": [
        {"to":"K8","frame":4,"why":"releasing the GIL during long C++ work"}
      ],
      "7": [
        {"to":"H6","frame":2,"why":"how a CUDA graph replays one step"}
      ]
    }
  },
  "X7": {
    frames: {
      "3": [
        {"s":0,"to":"H2","frame":1,"why":"why decode time is bytes divided by bandwidth"},
        {"s":1,"to":"H6","frame":2,"why":"how a CUDA graph replays one step"}
      ],
      "5": [
        {"to":"K7","why":"how Dynamo and Inductor capture and fuse ops"},
        {"to":"H6","frame":2,"why":"how a CUDA graph replays one step"}
      ],
      "7": [
        {"to":"H7","frame":2,"why":"reading torch.profiler output for GPU time"}
      ]
    },
    flow: {
      "0": [
        {"to":"F11","frame":3,"why":"why linear weights are stored [out, in]"}
      ],
      "6": [
        {"to":"H6","frame":6,"why":"why graphs force bucketed batch sizes"}
      ],
      "7": [
        {"to":"K5","frame":0,"why":"how Triton kernels are written per block"}
      ]
    }
  },
  "O1": {
    frames: {
      "0": [
        {"s":0,"to":"O1","frame":3,"why":"which sm_XX each GPU generation uses"},
        {"s":2,"to":"O2","frame":3,"why":"how the toolkit mounts host driver libraries"}
      ],
      "4": [
        {"s":2,"to":"M7","frame":1,"why":"why engines pre-allocate a KV pool"},
        {"s":3,"to":"P3","why":"where DCGM SM-activity metrics fit in monitoring"}
      ],
      "6": [
        {"box":"topo -m","to":"H9","frame":1,"why":"how GPUs connect via NVLink inside a node"},
        {"box":"/dev/shm, ulimits","to":"O2","frame":4,"why":"why NCCL needs a large /dev/shm"},
        {"box":"DCGM / Fabric Mgr","to":"D8","why":"how Xid errors and NCCL timeouts signal failure"}
      ]
    },
    flow: {
      "5": [
        {"to":"M7","frame":1,"why":"how the KV pool is sized after overheads"}
      ],
      "6": [
        {"to":"D1","frame":2,"why":"why TP leaves partial sums on each GPU"},
        {"to":"D2","frame":2,"why":"how ring all-reduce combines the shards"}
      ],
      "7": [
        {"to":"D8","why":"how Xid errors and NCCL timeouts signal failure"}
      ]
    }
  },
  "O2": {
    frames: {
      "0": [
        {"s":0,"to":"O1","frame":0,"why":"which CUDA layers live on host vs image"}
      ],
      "4": [
        {"s":0,"to":"D1","frame":2,"why":"why TP ranks exchange data every layer"}
      ],
      "5": [
        {"s":1,"to":"O4","frame":2,"why":"why node-local NVMe beats remote weight pulls"}
      ],
      "7": [
        {"s":0,"box":"starting","to":"O4","frame":0,"why":"what each time-to-ready stage costs"},
        {"s":1,"to":"P3","frame":1,"why":"which engine metrics Prometheus should scrape"},
        {"s":2,"box":"unhealthy","to":"O3","frame":5,"why":"startup vs liveness probes for slow loads"}
      ]
    },
    flow: {
      "3": [
        {"to":"O1","frame":1,"why":"why host driver must cover image CUDA"}
      ],
      "5": [
        {"to":"M7","frame":1,"why":"how the engine sizes the KV pool"},
        {"to":"H6","frame":6,"why":"why graphs are captured per batch size"}
      ],
      "6": [
        {"to":"D8","why":"draining in-flight requests before shutdown"}
      ]
    }
  },
  "O3": {
    frames: {
      "0": [
        {"s":4,"to":"P3","why":"how DCGM GPU metrics feed dashboards"},
        {"s":5,"to":"O3","frame":3,"why":"how MIG slices isolate tenants on one GPU"}
      ],
      "1": [
        {"s":1,"box":"Scheduler","to":"H9","frame":4,"why":"why tensor parallelism stays inside a node"}
      ],
      "2": [
        {"s":7,"to":"D3","frame":1,"why":"how TP size is picked to fit weights"}
      ],
      "5": [
        {"to":"O4","frame":0,"why":"where the 230 s time-to-ready goes"}
      ],
      "6": [
        {"s":1,"to":"D7","frame":1,"why":"which signals predict SLO pain"},
        {"s":1,"to":"O4","frame":3,"why":"fixes that shrink cold start per stage"}
      ]
    },
    flow: {
      "1": [
        {"to":"H9","frame":4,"why":"why tensor parallelism stays inside a node"}
      ]
    }
  },
  "O4": {
    frames: {
      "0": [
        {"s":2,"to":"F11","frame":2,"why":"how parameter count sets checkpoint bytes"},
        {"s":4,"to":"H6","frame":6,"why":"why graphs are captured per batch size"}
      ],
      "1": [
        {"s":2,"to":"H9","frame":0,"why":"the bandwidth ladder from HBM down to PCIe"}
      ],
      "4": [
        {"to":"F11","frame":1,"why":"layout of a safetensors header and tensors"},
        {"s":1,"to":"D1","frame":2,"why":"how TP splits each weight matrix per GPU"}
      ],
      "5": [
        {"to":"D7","frame":3,"why":"why reactive scaling lags the traffic ramp"}
      ],
      "7": [
        {"s":2,"box":"Same artifact","to":"Q4","frame":0,"why":"which evidence a quality gate needs"}
      ]
    },
    flow: {
      "0": [
        {"to":"D7","frame":1,"why":"why queue depth predicts SLO pain"}
      ],
      "2": [
        {"to":"O1","why":"what a CUDA context costs per process"}
      ],
      "4": [
        {"to":"H6","frame":3,"why":"why async copies need pinned host memory"}
      ],
      "5": [
        {"to":"M7","frame":1,"why":"how a profiling pass sizes the KV pool"}
      ],
      "6": [
        {"to":"K7","why":"what torch.compile does at warm-up"}
      ]
    }
  },
  "O5": {
    flow: {
      "1": [
        {"to":"F14","frame":4,"why":"why batched kernels are not bit-exact"}
      ],
      "2": [
        {"to":"Q4","frame":4,"why":"how to tell a real eval drop from noise"}
      ],
      "4": [
        {"to":"P2","frame":1,"why":"what makes a benchmark run trustworthy"}
      ],
      "7": [
        {"to":"P8","why":"how canaries compare SLOs before ramping"}
      ]
    }
  },
  "O6": {
    flow: {
      "4": [
        {"to":"P5","frame":4,"why":"on-demand vs reserved vs spot trade-offs"}
      ],
      "5": [
        {"to":"O1","frame":6,"why":"which versions to fingerprint before measuring"}
      ],
      "6": [
        {"to":"P5","frame":2,"why":"why idle GPU hours still cost money"}
      ]
    }
  }
};
