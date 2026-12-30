import { csvCell } from './demo-csv';

describe('csvCell', () => {
  // The same cases as in the tests of the API.
  it.each([
    [null, ''],
    ['', ''],
    ['Blue Harbor Supplies', 'Blue Harbor Supplies'],
    ['a-b=c@d+e', 'a-b=c@d+e'],
    ['=1+1', "'=1+1"],
    ['+5', "'+5"],
    ['-5', "'-5"],
    ['@x', "'@x"],
    ['\tx', "'\tx"],
    ['\rx', '"\'\rx"'],
    ['a,b', '"a,b"'],
    ['say "yes"', '"say ""yes"""'],
    ['a\nb', '"a\nb"'],
    ['a\r\nb', '"a\r\nb"'],
    ['=a,b', '"\'=a,b"'],
    ['Acme;=1+1', "Acme;'=1+1"],
    ['Acme; =1+1', "Acme; '=1+1"],
    ['=1;+2; -3;@x', "'=1;'+2; '-3;'@x"],
    ['Acme\t=1+1', "Acme\t'=1+1"],
    ['Acme\n=1+1', '"Acme\n\'=1+1"'],
    ['Acme\r\n @x', '"Acme\r\n \'@x"'],
    ['\t=1', "'\t'=1"],
    ['\uFF1D1+1', "'\uFF1D1+1"],
    ['\uFF0B1', "'\uFF0B1"],
    ['\uFF0D1', "'\uFF0D1"],
    ['\uFF20x', "'\uFF20x"],
    ['Acme;\uFF1D1', "Acme;'\uFF1D1"],
    ['Acme;"=1+1"', '"Acme;""\'=1+1"""'],
    ['Acme; " =1+1', '"Acme; "" \'=1+1"'],
    ['Acme; "Sons"', '"Acme; ""Sons"""'],
    ['A-B', 'A-B'],
    ['a+b@example.com', 'a+b@example.com'],
    ['Acme; Sons', 'Acme; Sons'],
  ])('writes %j as %j', (value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });
});
