function decimalPlaces(value) {
  const [mantissa, exponent] = String(value).split("e");
  return (mantissa.split(".")[1]?.length ?? 0) - Number(exponent ?? 0);
}

function packRows(rows) {
  if (!rows.length) return undefined;
  const scales = rows[0].map((_, column) => {
    const places = rows.reduce(
      (most, row) => Math.max(most, decimalPlaces(row[column])),
      0,
    );
    return 10 ** places;
  });
  const columns = [];
  for (const [column, scale] of scales.entries()) {
    let previous = 0;
    const deltas = [];
    for (const row of rows) {
      const value = row[column];
      const integer = Math.round(value * scale);
      const delta = integer - previous;
      // Preserve the exact published decimal as a JavaScript number. Leave
      // the original rows in any table that cannot be encoded losslessly.
      if (
        !Number.isSafeInteger(integer) ||
        !Number.isSafeInteger(delta) ||
        !Object.is(integer / scale, value)
      )
        return undefined;
      deltas.push(delta);
      previous = integer;
    }
    columns.push(deltas.join(","));
  }
  return { scales, columns };
}

export function packGrowthData(data) {
  return {
    ...data,
    tables: data.tables.map(({ data: rows, ...table }) => ({
      ...table,
      data: packRows(rows) ?? rows,
    })),
  };
}

export function unpackGrowthData(data) {
  return {
    ...data,
    tables: data.tables.map(({ data: rows, ...table }) => {
      if (Array.isArray(rows)) return { ...table, data: rows };
      const columns = rows.columns.map((column, index) => {
        let integer = 0;
        return column.split(",").map((delta) => {
          integer += Number(delta);
          return integer / rows.scales[index];
        });
      });
      return {
        ...table,
        data: columns[0].map((_, row) => columns.map((column) => column[row])),
      };
    }),
  };
}
