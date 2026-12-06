# Long-horizon evaluation

Model: qwen3.5:4b-q4_K_M · engine: native · num_ctx: 8192

| Task | Variant | Run ID | Steps | Calls | Seconds | Result | Reasons |
|---|---|---|---:|---:|---:|---|---|
| T1 | clean | longhorizon:T1:clean:1364f07d41724ee7bef627a0bc606e97 | 1 | 0 | 4.86 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |

Tasks: 1; runs: 1; pass rate: 0.0%; calls min/median/max: 0/0/0; runs ≥15 calls: 0; budget exhausted: 0.
