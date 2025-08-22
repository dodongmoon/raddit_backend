const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5001;

// Gemini AI 초기화
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// CORS 설정 (배포/개발 모두 허용)
app.use(cors({
  origin: (origin, cb) => cb(null, true),
  credentials: true
}));

app.use(express.json());

// Reddit 데이터 가져오기 테스트 엔드포인트
app.get('/api/reddit/:subreddit', async (req, res) => {
  const { subreddit } = req.params;
  const { limit = 10, sort = 'hot', after } = req.query;

  console.log(`🔍 Reddit 데이터 요청: r/${subreddit} (${sort})`);

  try {
    // Reddit .json 엔드포인트 구성
    const isHome = String(subreddit).toLowerCase() === 'home';
    const isPopular = String(subreddit).toLowerCase() === 'popular';
    const afterParam = after ? `&after=${after}` : '';
    const redditUrl = isHome
      ? `https://www.reddit.com/r/all/${sort}.json?limit=${limit}${afterParam}`
      : isPopular
        ? `https://www.reddit.com/r/popular/${sort}.json?limit=${limit}${afterParam}`
        : `https://www.reddit.com/r/${subreddit}/${sort}.json?limit=${limit}${afterParam}`;
    console.log(`📡 요청 URL: ${redditUrl}`);

    const response = await axios.get(redditUrl, {
      headers: {
        'User-Agent': 'RadditEnglish/1.0.0 (Educational Purpose)',
        'Accept': 'application/json',
      },
      timeout: 10000 // 10초 타임아웃
    });

    console.log(`✅ Reddit 응답 성공: ${response.status}`);
    
    // 데이터 파싱 (미디어 정보 포함)
    const data = response.data?.data || {};
    const posts = (data.children || []).map(child => ({
      id: child.data.id,
      title: child.data.title,
      selftext: child.data.selftext,
      author: child.data.author,
      score: child.data.score,
      num_comments: child.data.num_comments,
      url: child.data.url,
      subreddit: child.data.subreddit,
      created_utc: child.data.created_utc,
      permalink: child.data.permalink,
      ups: child.data.ups,
      downs: child.data.downs,
      over_18: child.data.over_18,
      // 미디어 관련 필드들 추가
      post_hint: child.data.post_hint,
      is_video: child.data.is_video,
      media: child.data.media,
      preview: child.data.preview,
      url_overridden_by_dest: child.data.url_overridden_by_dest,
      thumbnail: child.data.thumbnail
    })).filter(post => 
      !post.over_18 // NSFW 필터링만 (본문 길이 조건 제거)
    );

    console.log(`📝 필터링된 게시글 수: ${posts.length}`);

    res.json({
      success: true,
      subreddit,
      posts,
      total: posts.length,
      after: data.after || null
    });

  } catch (error) {
    console.error('❌ Reddit API 오류:', error.message);
    
    if (error.response) {
      console.error('응답 상태:', error.response.status);
      console.error('응답 헤더:', error.response.headers);
    }

    res.status(500).json({
      success: false,
      error: error.message,
      status: error.response?.status,
      message: 'Reddit 데이터를 가져올 수 없습니다.'
    });
  }
});

// 서버 상태 확인
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    message: 'Reddit Proxy Server is running',
    timestamp: new Date().toISOString()
  });
});

// AI 해설 생성 엔드포인트
app.post('/api/analyze', async (req, res) => {
  const { title, content, post_hint, url, analysis_type = 'post' } = req.body;

  if (!title && !content) {
    return res.status(400).json({
      success: false,
      error: '제목 또는 내용이 필요합니다.'
    });
  }

  console.log('🤖 AI 분석 요청:', { title: title?.substring(0, 50), contentLength: content?.length });

  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    
    let prompt;
    
    if (analysis_type === 'comments') {
      // 댓글 분석: 해석 파트는 '순수 번역'만, 설명 금지
      prompt = `
아래 Reddit 댓글들을 한국어로 자연스럽고 간결하게 '그 자체의 의미만' 번역하세요. 설명/요약/추측/분석 금지.
줄마다 해당 댓글의 번역만 출력하세요. 불필요한 머리말/제목/구분선/마크다운 금지.

원문 댓글:
${content}

출력 형식(예시):
댓글 1: (번역문)
댓글 2: (번역문)
댓글 3: (번역문)
`;
    } else {
      // 본문 분석: 해석 파트는 '순수 번역'만, 설명 금지
      const isMediaPost = post_hint === 'image' || post_hint === 'hosted:video' || post_hint === 'rich:video';
      
      prompt = `
영어 학습자를 위한 Reddit 게시글 분석을 해주세요. 라이트하고 쉽게 접근할 수 있도록 3가지 핵심만 분석해주세요.

제목: "${title || ''}"
${isMediaPost ? `미디어 타입: ${post_hint || '이미지/동영상'}` : ''}
내용: "${content || (isMediaPost ? '(이미지/동영상 포스트 - 제목 중심 분석)' : '')}"
${url && isMediaPost ? `URL: ${url}` : ''}

다음 형식으로 분석해주세요:

## 📖 전체 해석
(아래 지침 준수)
- 원문을 한국어로 자연스럽고 간결하게 '그대로' 번역하세요.
- 설명/요약/추측/분석/배경 설명 금지. 번역문만 출력.

## 🎯 주요 슬랭/표현
(있다면 2-3개 정도만 골라서)
- **표현**: 의미와 사용법 설명
- **표현**: 의미와 사용법 설명

## 🌍 문화적 맥락
(해당하는 경우만)
미국/서구 문화적 배경이나 맥락 설명

---
*각 항목이 해당되지 않으면 "해당 없음"으로 표시해주세요.*
*모든 설명은 초급-중급 영어 학습자가 이해하기 쉽게 한국어로 작성해주세요.*
`;
    }

    const result = await model.generateContent(prompt);
    const analysis = result.response.text();

    console.log('✅ AI 분석 완료:', analysis.substring(0, 100) + '...');

    res.json({
      success: true,
      analysis,
      title,
      content: content?.substring(0, 200) + (content?.length > 200 ? '...' : '')
    });

  } catch (error) {
    console.error('❌ Gemini API 오류:', error.message);
    
    res.status(500).json({
      success: false,
      error: error.message,
      message: 'AI 분석 중 오류가 발생했습니다.'
    });
  }
});

// 특정 게시글의 댓글 가져오기
app.get('/api/reddit/:subreddit/comments/:postId', async (req, res) => {
  const { subreddit, postId } = req.params;

  console.log(`💬 댓글 요청: r/${subreddit}/comments/${postId}`);

  try {
    const redditUrl = `https://www.reddit.com/r/${subreddit}/comments/${postId}.json?limit=20`;
    console.log(`📡 댓글 요청 URL: ${redditUrl}`);

    const response = await axios.get(redditUrl, {
      headers: {
        'User-Agent': 'RadditEnglish/1.0.0 (Educational Purpose)',
        'Accept': 'application/json',
      },
      timeout: 10000
    });

    console.log(`✅ 댓글 응답 성공: ${response.status}`);
    
    // Reddit 댓글 API 응답 구조: [post_data, comments_data]
    const postData = response.data[0].data.children[0].data;
    const commentsData = response.data[1].data.children;

    // 상위 댓글 3개 추출 (의미있는 댓글만)
    const topComments = commentsData
      .map(comment => comment.data)
      .filter(comment => {
        // 기본 필터링
        if (!comment.body || 
            comment.body === '[deleted]' || 
            comment.body === '[removed]' ||
            comment.body.length < 20) {
          return false;
        }
        
        // 봇 댓글 필터링 (더 포괄적)
        const botAuthors = [
          'AutoModerator', 'automoderator', 'bot', 'Bot', 
          'modbot', 'ModBot', 'reddit', 'Reddit',
          'HelperBot', 'helperbot', 'AssistantBot'
        ];
        if (comment.author && botAuthors.some(botName => 
          comment.author.toLowerCase().includes(botName.toLowerCase()) ||
          comment.author.toLowerCase() === botName.toLowerCase()
        )) {
          return false;
        }
        
        // 모더레이터 규정 댓글 필터링 (더 포괄적)
        const moderatorKeywords = [
          'read our rules',
          'friendly reminder',
          'rule-breaking posts',
          'contact the moderators',
          'this action was performed automatically',
          'I am a bot',
          'please be wary',
          'expressly forbidden',
          'screenshots of reddit',
          'tiktok videos',
          'hate-speech',
          'political figures',
          'political content',
          'message/compose',
          'wiki/rules',
          'wiki/spam',
          'subreddit rules',
          'moderator',
          'violation',
          'banned',
          'removed for',
          'against the rules'
        ];
        
        const bodyLower = comment.body.toLowerCase();
        if (moderatorKeywords.some(keyword => bodyLower.includes(keyword))) {
          return false;
        }
        
        // 스티키 댓글 (공지) 필터링
        if (comment.stickied) {
          return false;
        }
        
        // 너무 낮은 점수의 댓글 필터링 (논란이 많거나 품질이 낮은 댓글)
        if (comment.score < -5) {
          return false;
        }
        
        return true;
      })
      .sort((a, b) => b.score - a.score) // 점수 순으로 정렬
      .slice(0, 3) // top3 댓글만 선별
      .map(comment => ({
        id: comment.id,
        author: comment.author,
        body: comment.body,
        score: comment.score,
        ups: comment.ups,
        created_utc: comment.created_utc,
        permalink: comment.permalink
      }));

    console.log(`💬 전체 댓글: ${commentsData.length}개, 필터링 후: ${topComments.length}개`);

    res.json({
      success: true,
      post: {
        id: postData.id,
        title: postData.title,
        selftext: postData.selftext,
        author: postData.author,
        score: postData.score,
        num_comments: postData.num_comments,
        created_utc: postData.created_utc,
        url: postData.url,
        permalink: postData.permalink,
        subreddit: postData.subreddit,
        ups: postData.ups,
        downs: postData.downs,
        over_18: postData.over_18,
        // 미디어 관련 필드들 추가
        post_hint: postData.post_hint,
        is_video: postData.is_video,
        media: postData.media,
        preview: postData.preview,
        url_overridden_by_dest: postData.url_overridden_by_dest,
        thumbnail: postData.thumbnail
      },
      comments: topComments,
      total_comments: topComments.length
    });

  } catch (error) {
    console.error('❌ 댓글 API 오류:', error.message);
    
    res.status(500).json({
      success: false,
      error: error.message,
      message: '댓글 데이터를 가져올 수 없습니다.'
    });
  }
});

// 지원되는 서브레딧 목록
app.get('/api/subreddits', (req, res) => {
  res.json({
    subreddits: [
      'popular',
      'AskReddit',
      'todayilearned', 
      'AmItheAsshole',
      'explainlikeimfive',
      'LifeProTips',
      'mildlyinteresting',
      'pics',
      'funny'
    ]
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Reddit Proxy Server가 포트 ${PORT}에서 실행 중입니다.`);
  console.log(`💻 테스트: http://localhost:${PORT}/api/health`);
  console.log(`📡 Reddit 데이터: http://localhost:${PORT}/api/reddit/AskReddit`);
});