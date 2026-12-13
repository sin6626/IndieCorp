"""本地模拟推理的模板（TS 3.5、R5）：4 种语言、每类请求一条顶格长度样例（离职信单独一段信件口吻），7 类资产各一个合法样例。

顶格长度：中日韩正好 150 个字符，英文正好 80 个词，用来在本地检查界面在最长文本下的排版。
每条文本都以「本地模拟」标记开头，推理来源如实标为 local-sim，绝不冒充模型输出。
"""

MAX_CJK_CHARS = 150
MAX_EN_WORDS = 80

LEAD = {
    'zh': {
        'interview': '【本地模拟推理】{speaker}的面试回答：',
        'stance': '【本地模拟推理】{speaker}的立场：',
        'chat': '【本地模拟推理】{speaker}的私聊回复：',
        'roast': '【本地模拟推理】{speaker}的毒舌复盘：',
        'resignation': '【本地模拟推理】{speaker}的离职信：',
    },
    'en': {
        'interview': '[Local simulation] {speaker} interview answer:',
        'stance': '[Local simulation] {speaker} stance:',
        'chat': '[Local simulation] {speaker} private reply:',
        'roast': '[Local simulation] {speaker} roast:',
        'resignation': '[Local simulation] {speaker} resignation letter:',
    },
    'ja': {
        'interview': '【ローカル模擬推論】{speaker}の面接回答：',
        'stance': '【ローカル模擬推論】{speaker}の立場：',
        'chat': '【ローカル模擬推論】{speaker}の個別返信：',
        'roast': '【ローカル模擬推論】{speaker}の辛口講評：',
        'resignation': '【ローカル模擬推論】{speaker}の退職届：',
    },
    'ko': {
        'interview': '[로컬 모의 추론] {speaker}의 면접 답변: ',
        'stance': '[로컬 모의 추론] {speaker}의 입장: ',
        'chat': '[로컬 모의 추론] {speaker}의 1:1 답변: ',
        'roast': '[로컬 모의 추론] {speaker}의 독설 회고: ',
        'resignation': '[로컬 모의 추론] {speaker}의 사직서: ',
    },
}

FILLER = {
    'zh': (
        '我支持这个方向，因为它最贴近目标用户，也最容易在两周内验证。另一个选项看起来稳妥，但会拖慢节奏、让现金流更紧张。'
        '我建议今天就把落地页改成单一卖点，再找二十位真实用户做访谈，把他们的原话整理进知识库。'
        '如果三天内转化率没有起色，我们就调整定价和渠道，而不是继续加功能。这段文字只用于本地自测，检验界面在最长文本下的排版，不来自任何模型。'
    ),
    'en': (
        'I back this direction because it sits closest to our target users and we can validate it within two weeks. '
        'The other option looks safer, but it slows us down and squeezes cash. Today I would rewrite the landing page around '
        'one promise, interview twenty real users, and save their exact words in the knowledge vault. If conversion does not '
        'move in three days, we change pricing and channels instead of adding features. This text only exists for local testing '
        'of the longest layout and was not produced by any model at all.'
    ),
    'ja': (
        'この方向を支持します。ターゲットユーザーに最も近く、二週間以内に検証しやすいからです。もう一つの案は安全そうに見えますが、'
        'テンポが落ち、資金繰りも厳しくなります。今日中にランディングページを一つの約束に絞り、実際のユーザー二十人に話を聞いて、'
        'その言葉をナレッジベースに残しましょう。三日で転換率が動かなければ、機能を足すのではなく価格とチャネルを見直します。'
        'この文章はローカルテスト専用で、どのモデルの出力でもありません。'
    ),
    'ko': (
        '이 방향을 지지합니다. 목표 사용자에게 가장 가깝고 2주 안에 검증하기 쉽기 때문입니다. 다른 선택지는 안전해 보이지만 '
        '속도를 늦추고 현금 흐름을 더 빠듯하게 만듭니다. 오늘 바로 랜딩 페이지를 하나의 약속으로 정리하고 실제 사용자 스무 명을 '
        '인터뷰해 그들의 말을 지식 베이스에 남기겠습니다. 사흘 안에 전환율이 움직이지 않으면 기능을 더하는 대신 가격과 채널을 '
        '바꾸겠습니다. 이 글은 로컬 테스트 전용이며 어떤 모델도 생성하지 않았습니다.'
    ),
}


#: 离职信（PRD 6.8）的顶格样例：第一人称，写明冲突、现金和连续被否决这几类原因。
RESIGNATION = {
    'zh': (
        '老板，这封信我写了很久。最近三次提案都被否决，和同事在发版节奏上的争执也一直没有解开。'
        '跑道只剩几天，我每天都在担心工资能不能按时发。我依然相信这个产品能帮到目标用户，但我已经没有力气继续这样耗下去。'
        '如果你愿意提价留人或者帮我们调解，我会认真考虑；否则今天就是我的最后一天。这段文字只用于本地自测，不来自任何模型。'
    ),
    'en': (
        'Boss, this letter took me a while to write. My last three proposals were turned down, and the fight with my teammate '
        'about release pace never got settled. The runway is down to a few days and I worry every morning about payroll. I still '
        'believe the product can help our target users, but I cannot keep going like this. If you raise my pay or help us make '
        'peace, I will think it over; otherwise today is my last day. This text only exists for local testing and was not produced by any model.'
    ),
    'ja': (
        '社長、この手紙を書くのに時間がかかりました。直近三回の提案はすべて却下され、リリースの進め方をめぐる同僚との対立も解けないままです。'
        'ランウェイは残り数日で、毎朝給料が払われるか心配しています。この製品がターゲットユーザーの役に立つとは今も信じていますが、'
        'もう続ける気力がありません。昇給か仲裁をしてくれるなら考え直しますが、そうでなければ今日が最後の日です。'
        'この文章はローカルテスト専用で、どのモデルの出力でもありません。'
    ),
    'ko': (
        '대표님, 이 편지를 쓰는 데 오래 걸렸습니다. 최근 세 번의 제안이 모두 거절됐고, 출시 속도를 두고 동료와 벌인 다툼도 끝나지 않았습니다. '
        '런웨이는 며칠밖에 남지 않아 매일 아침 월급이 나올지 걱정합니다. 이 제품이 목표 사용자에게 도움이 된다고 여전히 믿지만 '
        '더는 이렇게 버틸 힘이 없습니다. 연봉을 올려 주시거나 중재해 주시면 다시 생각해 보겠지만, 그렇지 않다면 오늘이 마지막 날입니다. '
        '이 글은 로컬 테스트 전용이며 어떤 모델도 생성하지 않았습니다.'
    ),
}


def cut(lang: str, text: str, cjk_chars: int, en_words: int) -> str:
    """按语言截到上限：英文按词，中日韩按字符。"""
    if lang == 'en':
        return ' '.join(text.split()[:en_words])
    return text[:cjk_chars]


def local_text(kind: str, lang: str, speaker: str) -> str:
    lang = lang if lang in FILLER else 'en'
    lead = LEAD[lang].get(kind, LEAD[lang]['chat']).format(speaker=speaker)
    filler = RESIGNATION if kind == 'resignation' else FILLER
    body = lead + (' ' if lang == 'en' else '') + filler[lang] * 2
    return cut(lang, body, MAX_CJK_CHARS, MAX_EN_WORDS)


def local_asset(asset_type: str, lang: str) -> dict:
    """7 类资产的合法样例（PRD 10.1 的结构与字数上限）。"""
    lang = lang if lang in FILLER else 'en'
    marker = LEAD[lang]['chat'].split('{speaker}')[0].strip()

    def text(cjk_chars: int, en_words: int) -> str:
        return cut(lang, f'{marker} {FILLER[lang]}', cjk_chars, en_words)

    samples = {
        'positioning': {'positioning': text(50, 30), 'targetUsers': text(30, 15), 'differentiator': text(60, 30)},
        'launch_post': {'platform': 'X', 'body': text(280, 45), 'hashtags': ['#IndieCorp', '#LocalSim', '#Launch']},
        'pricing': {
            'tiers': [
                {'name': 'Starter', 'monthlyPrice': 9, 'perks': [text(20, 8)] * 3},
                {'name': 'Pro', 'monthlyPrice': 29, 'perks': [text(20, 8)] * 4},
                {'name': 'Team', 'monthlyPrice': 79, 'perks': [text(20, 8)] * 5},
            ],
            'recommendedTier': 'Pro',
            'rationale': text(80, 40),
        },
        'objection_reply': {'items': [{'objection': text(40, 20), 'reply': text(120, 60)} for _ in range(3)]},
        'landing_hero': {'headline': text(24, 12), 'subheadline': text(50, 25), 'sellingPoints': [text(30, 15)] * 3, 'cta': text(8, 4)},
        'competitor_counter': {'competitor': text(40, 20), 'differentiators': [text(40, 20)] * 3, 'slogan': text(30, 15)},
        'chat_note': {'question': text(60, 30), 'answer': text(150, 80)},
    }
    return samples.get(asset_type, samples['positioning'])
