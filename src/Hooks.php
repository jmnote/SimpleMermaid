<?php

namespace SimpleMermaid;

use MediaWiki\Html\Html;
use MediaWiki\Output\OutputPage;
use MediaWiki\Parser\Parser;
use MediaWiki\Parser\ParserOutput;
use MediaWiki\Parser\PPFrame;

class Hooks
{
    private const DATA_KEY = 'simple-mermaid';

    public static function onParserFirstCallInit(Parser $parser)
    {
        $parser->setHook('mermaid', [self::class, 'renderMermaid']);

        return true;
    }

    public static function onOutputPageParserOutput(OutputPage $out, ParserOutput $parserOutput)
    {
        if ($parserOutput->getExtensionData(self::DATA_KEY)) {
            $out->addModules(['ext.simpleMermaid']);
        }

        return true;
    }

    public static function renderMermaid($input, array $args, Parser $parser, PPFrame $frame)
    {
        $source = (string) $input;

        if (trim($source) === '') {
            return '';
        }

        $parser->getOutput()->setExtensionData(self::DATA_KEY, true);

        $attributes = [
            'class' => self::buildClassName($args),
            'data-simple-mermaid' => '1',
        ];

        if (isset($args['align']) && in_array($args['align'], ['left', 'center', 'right'], true)) {
            $attributes['data-align'] = $args['align'];
        }

        if (isset($args['group'])) {
            $group = (string) $args['group'];
            $attributes['data-sequence-group'] = preg_match('/^[A-Za-z][A-Za-z0-9_-]{0,63}$/D', $group) ? $group : '';
        }

        return [
            Html::element('div', $attributes, $source),
            'markerType' => 'nowiki',
        ];
    }

    private static function buildClassName(array $args)
    {
        $classes = ['mermaid', 'simple-mermaid'];

        if (isset($args['class']) && $args['class'] !== '') {
            $classes[] = trim((string) $args['class']);
        }

        return implode(' ', $classes);
    }
}
