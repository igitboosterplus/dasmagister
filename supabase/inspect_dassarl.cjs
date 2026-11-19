const fs = require('fs');

const content = fs.readFileSync('src/components/DasSarl/DasSarlManagerFeatures.tsx', 'utf-8');
const lines = content.split('\n');

lines.forEach((line, i) => {
  if (line.includes('reports') || line.includes('report') || line.includes('doleance')) {
    console.log(`Line ${i + 1}: ${line.trim()}`);
  }
});

