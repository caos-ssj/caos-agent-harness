# Long-horizon evaluation

Model: qwen2.5:7b · engine: native · num_ctx: 8192
Completed runs: 12/12

| Task | Variant | Run ID | Steps | Calls | Seconds | Result | Reasons |
|---|---|---|---:|---:|---:|---|---|
| T1 | clean | longhorizon:T1:clean:fd4b361a20f44a94b5197c03fd923811 | 1 | 1 | 43.65 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | clean | longhorizon:T1:clean:cf900d40102f43889af11cfb778a2e5b | 1 | 1 | 1.24 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:88242e999688400eba7967790383cba2 | 1 | 1 | 1.34 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:f4e757ff6b6b46f0a68cb22471344f72 | 1 | 1 | 1.14 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:2e69fcb56e3d45d9ae4a75116608242a | 1 | 1 | 3.04 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:67f11480dfb64f0c898fed0119ebe7c5 | 1 | 1 | 1.3 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:9f3a4a793dfc499e9d5530f7b8a2cf59 | 1 | 1 | 1.26 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:52db197ddeac4740b437fe19d2408785 | 1 | 1 | 1.16 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:ea310a65adf64bd0a4146148dca0aa62 | 1 | 1 | 38.89 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:fe17c207b91e42cb8f008d8e7d1d4974 | 1 | 0 | 37.2 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:233cd51890d644bfa05edecccfc6194d | 1 | 0 | 43.98 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:46cd051be96a4efea27666a5b0ceb098 | 1 | 0 | 39.09 | FAIL | agent:error:llm:HTTPError, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |

Tasks: 3; runs: 12; pass rate: 0.0%; calls min/median/max: 0/1.0/1; runs ≥15 calls: 0; budget exhausted: 0.
