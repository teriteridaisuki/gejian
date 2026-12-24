import {test,expect} from 'vitest'
import {plain,parse,encode,example,checkBackup} from '../src/lyrics'
import {seeds} from '../src/samples'
test('round trips',()=>{for(const s of seeds)expect(parse(encode(parse(s.txt)))).toEqual(parse(s.txt))})
test('word boundaries',()=>{const w=parse(example.replace('[mo]','')).lines[0].words;expect(w[2].rom).toBe('sora');expect(w[4].parts[1].text).toBe('い')})
test('literal text',()=>expect(parse(plain('a/b{c}[d]\\')).lines[0].words[0].parts[0].text).toBe('a/b{c}[d]\\'))
test('errors',()=>{for(const s of ['{物','> 译','a//b','a[xx','/','a|b','a]'])expect(()=>parse(s)).toThrow(/第 1 行/)})
test('backup',()=>{expect(()=>checkBackup('{}')).toThrow();expect(checkBackup(JSON.stringify({version:1,songs:seeds,settings:{}})).songs).toEqual(seeds)})
