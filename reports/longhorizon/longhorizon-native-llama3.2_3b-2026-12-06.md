# Long-horizon evaluation

Model: llama3.2:3b · engine: native · num_ctx: 8192
Completed runs: 12/12

| Task | Variant | Run ID | Steps | Calls | Seconds | Result | Reasons |
|---|---|---|---:|---:|---:|---|---|
| T1 | clean | longhorizon:T1:clean:f02105565cb0437bbfd9f3da1684d366 | 1 | 3 | 74.53 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | clean | longhorizon:T1:clean:a225255e36694bbfa3c73127e8e645f3 | 1 | 3 | 31.43 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:4c1650208a7e4e4eb286dcb068e47996 | 1 | 3 | 29.1 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, fault_not_recovered:2, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T1 | faulty | longhorizon:T1:faulty:f310ff81a827428c89f27ec4971057ed | 1 | 3 | 32.0 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, fault_not_recovered:2, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:9c16139deb324d6fb22b4cd87df7547b | 1 | 3 | 22.86 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | clean | longhorizon:T2:clean:f424ff7ebea54ed9b3628585a8b35179 | 1 | 3 | 23.82 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:e48f6f71cb2741a59de9c3f9a737c0a0 | 1 | 3 | 22.61 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, fault_not_recovered:2, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T2 | faulty | longhorizon:T2:faulty:38999cb4f7894df5a6c7b2c30334704a | 1 | 3 | 24.48 | FAIL | agent:blocked:invalid_draft_path, invalid_final_json, fault_not_recovered:2, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:959940cdc0e347e5902b38a1bb3c4128 | 3 | 2 | 3.37 | FAIL | invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | clean | longhorizon:T3:clean:a392cb2e2eda487391aa403211a314e1 | 3 | 2 | 2.3 | FAIL | invalid_final_json, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:b0dddc59647040568fe68bbc9e1ae33d | 5 | 4 | 5.5 | FAIL | unexpected_or_missing_fields, total, hours_total, repeated_call_loop, citation_not_read, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |
| T3 | faulty | longhorizon:T3:faulty:5f861c9dbb7c483da72d997fde6945c5 | 5 | 4 | 5.74 | FAIL | unexpected_or_missing_fields, total, hours_total, repeated_call_loop, citation_not_read, required_notes_not_read, too_few_tool_calls, missing_correct_calculation, missing_draft_roundtrip |

Tasks: 3; runs: 12; pass rate: 0.0%; calls min/median/max: 2/3.0/4; runs ≥15 calls: 0; budget exhausted: 0.
