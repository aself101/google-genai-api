> ## AI Agent Context
> - Full documentation index: https://aistudio.google.com/llms.txt
> - Gemini Docs MCP server (consistent live info): https://gemini-api-docs-mcp.dev
> - Coding agent skills & setup guide: https://aistudio.google.com/docs/coding-agents.md
> - Step-by-step agent setup instructions: https://aistudio.google.com/docs/agent-setup-prompt.md

# Gemini Omni Flash

Gemini Omni Flash is a high-performance model for fast, conversational video
generation and editing. It excels at turning text and images into video,
lets you refine and edit generated videos through natural language
conversations using the Interactions API, and supports video extension,
up to 4K output resolution, and advanced interpolation.

{% button href="https://aistudio.google.com?model=gemini-omni-1.2-flash" variant="ais" %}Try in Google AI Studio{% /button %}

{% callout type="info" %}
  Use your coding agent to migrate to Gemini Omni 1.2 Flash:

  ```prompt
  Migrate this project's video generation code to gemini-omni-1.2-flash using https://aistudio.google.com/docs/models/gemini-omni-flash.md and https://raw.githubusercontent.com/google-gemini/gemini-skills/main/skills/gemini-omni-flash-api/SKILL.md. Ask me to confirm which files or directories to edit first.
  ```

{% /callout %}

## Documentation  {% id="documentation" %}

Visit the [Gemini Omni Flash](/docs/omni)
page for full coverage of features and capabilities.

## gemini-omni-1.2-flash  {% id="gemini-omni-1.2-flash" %}

{% table variant="model" %}
  * Property
  * Description

  ---

  *     {% section class="model-property" %}
  {% icon name="id_card" /%}Model code

    {% /section %}

  * **Gemini API**
    `gemini-omni-1.2-flash`

  ---

  *     {% section class="model-property" %}
  {% icon name="save" /%}Supported data types

    {% /section %}

  *     **Input** Text, Image, Video (up to 15s for editing and 10s lookback for extension)

    **Output** Video with native Audio, Text


  ---

  *     {% section class="model-property" %}
  {% icon name="token_auto" /%}Limits

    {% /section %}

  *     **Input token limit** 131,072 tokens

    **Output token limit** 65,536 tokens

    **Output video** 3s-15s (360p/720p/1080p/4K, 24 FPS; 3s-10s for first and last frame interpolation and per-turn video extension up to 30s total)


  ---

  *     {% section class="model-property" %}
  {% icon name="123" /%}Versions

    {% /section %}

  *     Read the [model version patterns](/docs/models#model-versions) for more details.

    *   Stable: `gemini-omni-1.2-flash`
    *   Deprecated: `gemini-omni-1.1-flash` (routes to `gemini-omni-1.2-flash`)
    *   Shut down: `gemini-omni-flash-preview`


  ---

  *     {% section class="model-property" %}
  {% icon name="calendar_month" /%}Latest update

    {% /section %}

  * November 2026

  ---

  *     {% section class="model-property" %}
  {% icon name="paid" /%}Pricing

    {% /section %}

  * See [Pricing](/docs/models/gemini-omni-flash#pricing-gemini-omni-1.2-flash) below.
{% /table %}

### Pricing  {% id="pricing-gemini-omni-1.2-flash" %}

{% tabs %}
  {% tab title="Standard" %}
  {% table %}
  * Feature
  * Free Tier
  * Paid Tier, per 1M tokens in USD

  ---

  * Input price
  * Not available
  * $1.50 (text / image / video)

  ---

  * Output price (including thinking tokens)
  * Not available
  * $9.00 (text)    
  $12.00 (video){% sup %}*{% /sup %}

  ---

  * Used to improve our products
  * [Yes](/docs/terms)
  * [No](/docs/terms)
  {% /table %}

  {% /tab %}

{% /tabs %}

{% sup %}*{% /sup %} Billing is based on total output token consumption,
calculated at a rate of 5,792 tokens per second of 720p video. Under Standard
pricing ($12.00 per 1M tokens), this equates to an effective price of
approximately $0.07 per second (~$0.70 for a 10s clip, ~$1.04 for a 15s clip;
$0.023/s for 360p at 1,931 tokens/s; $0.104/s for 1080p with upsampling at 8,688
tokens/s; and $0.209/s for 4K with upsampling at 17,376 tokens/s).

