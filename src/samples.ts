import {example,type Song} from './lyrics'
const samples=[example+`
{風|かぜ}[kaze]/が[ga]/{窓|まど}[mado]/を[o]/{開|ひら}く[hiraku]
> 风吹开了窗
{遠|とお}い[tooi]/{島|しま}[shima]/が[ga]/{見|み}える[mieru]
> 远处的岛屿映入眼帘
{白|しろ}い[shiroi]/{雲|くも}[kumo]/が[ga]/{流|なが}れる[nagareru]
> 白云缓缓飘过
{海|うみ}[umi]/の[no]/{色|いろ}[iro]/が[ga]/{変|か}わる[kawaru]
> 海的颜色变了

{朝|あさ}[asa]/の[no]/{光|ひかり}[hikari]/が[ga]/{差|さ}す[sasu]
> 晨光洒了进来
{小|ちい}さな[chiisana]/{鳥|とり}[tori]/が[ga]/{飛|と}ぶ[tobu]
> 小鸟飞起
{波|なみ}[nami]/の[no]/{音|おと}[oto]/が[ga]/{聞|き}こえる[kikoeru]
> 听得见海浪的声音
{砂|すな}[suna]/に[ni]/{足跡|あしあと}[ashiato]/が[ga]/{残|のこ}る[nokoru]
> 沙地上留下了脚印
{庭|にわ}[niwa]/の[no]/{花|はな}[hana]/が[ga]/{咲|さ}いた[saita]
> 庭院里的花开了
{今日|きょう}[kyou]/も[mo]/{空|そら}[sora]/が[ga]/{青|あお}い[aoi]
> 今天的天空依然湛蓝`,`[歌名] 小さな駅
[歌手] 水野 葵

{小|ちい}さな[chiisana]/{駅|えき}[eki]/で[de]/{待|ま}つ[matsu]
> 在小站等候
{時計|とけい}[tokei]/は[wa]/{九時|くじ}[kuji]
> 钟指向九点
{列車|れっしゃ}[ressha]/が[ga]/{来|く}る[kuru]
> 列车进站了`,`[歌名] 雨の手紙
[歌手] 朝凪

{雨|あめ}[ame]/の[no]/{音|おと}[oto]/を[o]/{聞|き}く[kiku]
> 听雨声
{手紙|てがみ}[tegami]/を[o]/{書|か}く[kaku]
> 写一封信
{明日|あした}[ashita]/は[wa]/{晴|は}れる[hareru]
> 明天会放晴`]
export const seeds:Song[]=samples.map((txt,i)=>({id:'sample-'+i,txt,fav:i===0}))
