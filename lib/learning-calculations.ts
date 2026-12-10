import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { PyodideInterface } from 'pyodide';
import { LearningError, nonempty } from './learning-contract';
import type { CalculationEvidence } from './types';

const operations = ['sum', 'difference', 'product', 'divide', 'power', 'sqrt', 'log', 'mean', 'median', 'sample_stdev', 'binomial_probability', 'sample_size_proportion'] as const;
export const calculationOperations = operations.join(' | ');
export const calculationRequest = z.object({
  label: nonempty, operation: z.enum(operations), values: z.array(z.number().min(-1e9).max(1e9)).min(1).max(1000), expected: z.number(),
});
type Calculation = z.infer<typeof calculationRequest>;
const run = promisify(execFile);
let wasm: Promise<PyodideInterface> | undefined;

// Only this program runs. Upstream input is validated numeric data for allowlisted operations.
const PYTHON = `import json, math, statistics

def verify(payload):
    results = []
    for c in json.loads(payload):
        v = c['values']
        op = c['operation']
        if op == 'sum': r = math.fsum(v)
        elif op == 'difference': r = v[0] - v[1]
        elif op == 'product': r = math.prod(v)
        elif op == 'divide': r = v[0] / v[1]
        elif op == 'power': r = math.pow(v[0], v[1])
        elif op == 'sqrt': r = math.sqrt(v[0])
        elif op == 'log': r = math.log(v[0])
        elif op == 'mean': r = statistics.mean(v)
        elif op == 'median': r = statistics.median(v)
        elif op == 'sample_stdev': r = statistics.stdev(v)
        elif op == 'binomial_probability':
            n, k, p = int(v[0]), int(v[1]), v[2]
            r = math.comb(n, k) * p**k * (1-p)**(n-k)
        elif op == 'sample_size_proportion': r = math.ceil(v[0]**2 * v[1] * (1-v[1]) / v[2]**2)
        results.append(r)
    return json.dumps(results, allow_nan=False)`;

function checkOperands({ operation, values }: Calculation) {
  const [a, b, c] = values;
  if ((['divide', 'power', 'difference'].includes(operation) && values.length !== 2) ||
      (['sqrt', 'log'].includes(operation) && values.length !== 1) ||
      (operation === 'sample_stdev' && values.length < 2)) throw new LearningError('El cálculo tiene una cantidad de operandos incorrecta.', 502);
  if (operation === 'sample_size_proportion' && (values.length !== 3 || a <= 0 || b <= 0 || b >= 1 || c <= 0 || c >= 1)) {
    throw new LearningError('El tamaño muestral requiere valor crítico, proporción y margen de error válidos.', 502);
  }
  if (operation === 'binomial_probability' && (values.length !== 3 || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || a > 500 || b < 0 || b > a || c < 0 || c > 1)) {
    throw new LearningError('La probabilidad binomial requiere n, k y p válidos.', 502);
  }
}

async function executePython(payload: string): Promise<{ results: number[]; engine: CalculationEvidence['engine'] }> {
  try {
    const { stdout } = await run(process.env.SKILL_ATLAS_PYTHON_EXECUTABLE || 'python3', ['-I', '-S', '-B', '-c', `${PYTHON}\nimport sys\nprint(verify(sys.argv[1]))`, payload], { timeout: 2500, maxBuffer: 16_384 });
    return { results: JSON.parse(stdout), engine: 'Python' };
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  wasm ??= import('pyodide').then(({ loadPyodide }) => loadPyodide({ jsglobals: {} })).catch((error: unknown) => {
    wasm = undefined;
    throw error;
  });
  const interpreter = await wasm;
  interpreter.globals.set('skill_atlas_input', payload);
  try {
    const results = JSON.parse(interpreter.runPython(`${PYTHON}\nverify(skill_atlas_input)`));
    return { results, engine: 'Python WASM' };
  } finally {
    interpreter.globals.delete('skill_atlas_input');
  }
}

export async function verifyCalculations(calculations: Calculation[]): Promise<CalculationEvidence[]> {
  if (!calculations.length) return [];
  calculations.forEach(checkOperands);
  let evaluation: Awaited<ReturnType<typeof executePython>>;
  try {
    evaluation = await executePython(JSON.stringify(calculations.map(({ operation, values }) => ({ operation, values }))));
  } catch {
    throw new LearningError('La verificación en Python no pudo completar el cálculo. Reintenta con operandos válidos.', 502);
  }
  return calculations.map(({ label, operation, values, expected }, index) => {
    const result = evaluation.results[index];
    if (!Number.isFinite(result) || Math.abs(result - expected) > 1e-8 * Math.max(1, Math.abs(result))) {
      throw new LearningError(`La comprobación de «${label}» no coincide con el resultado del modelo. Reintenta el turno.`, 502);
    }
    return { expression: `${label} · ${operation}(${values.join(', ')})`, result, engine: evaluation.engine };
  });
}
