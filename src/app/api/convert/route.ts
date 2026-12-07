import { NextRequest, NextResponse } from 'next/server';
import { parseDocxToQuizDocument } from '@/lib/parser/docxParser';
import { packageQuizToQtiZip } from '@/lib/qti/qtiPackager';
import { DocxValidationError } from '@/lib/validation/docxValidator';
import type { QuizDocument } from '@/types/quiz';

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') ?? '';
    let quiz: QuizDocument;

    if (contentType.includes('application/json')) {
      const body = (await request.json()) as { quiz?: QuizDocument };
      if (!body?.quiz || !Array.isArray(body.quiz.questions)) {
        return NextResponse.json(
          {
            code: 'INVALID_PAYLOAD',
            error: 'Request body must include a valid QuizDocument.',
          },
          { status: 400 },
        );
      }
      quiz = body.quiz;
    } else {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json(
          {
            code: 'MISSING_FILE',
            error: 'No .docx file was provided in the request.',
          },
          { status: 400 },
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      quiz = await parseDocxToQuizDocument(buffer, file.name);
    }

    const packaged = await packageQuizToQtiZip(quiz);

    return new NextResponse(new Uint8Array(packaged.zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${packaged.outputFilename}"`,
        'X-Question-Count': String(quiz.questions.length),
        'X-Warning-Count': String(quiz.warnings.length),
      },
    });
  } catch (err) {
    if (err instanceof DocxValidationError) {
      return NextResponse.json(
        {
          code: err.code,
          error: err.message,
          suggestion: err.suggestion,
        },
        { status: 400 },
      );
    }

    const message = err instanceof Error ? err.message : 'Failed to generate QTI package.';
    return NextResponse.json(
      {
        code: 'CONVERT_FAILED',
        error: message,
      },
      { status: 500 },
    );
  }
}
