import { runContract } from 'agentcontract';
import contract from './contract.json' with { type: 'json' };

try {
  const [baseline, candidate] = contract.authorizedNetworks;
  const report = await runContract(contract, { baseline, candidate });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.exit;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
