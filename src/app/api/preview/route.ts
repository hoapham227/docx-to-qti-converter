import { NextRequest, NextResponse } from 'next/server';
import { parseDocxToQuizDocument } from '@/lib/parser/docxParser';
import { DocxValidationError } from '@/lib/validation/docxValidator';

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          code: 'MISSING_FILE',
          error: 'No .docx file was provided in the request.',
          suggestion: 'Upload a Word (.docx) file using the form field named "file".',
        },
        { status: 400 },
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const quiz = await parseDocxToQuizDocument(buffer, file.name);

    return NextResponse.json({ quiz });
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

    const message = err instanceof Error ? err.message : 'Unexpected parsing error.';
    return NextResponse.json(
      {
        code: 'PARSE_FAILED',
        error: message,
        suggestion: 'Check that the .docx file is valid and try saving it again in Word.',
      },
      { status: 500 },
    );
  }
}
