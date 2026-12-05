package net.minecraft.client.pluto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Pluto Client: the smallest JSON reader/writer that covers the cloud sync
 * payload. The game ships without Gson, and the payload is flat enough that a
 * recursive-descent parser is plenty.
 */
public final class PlutoJson
{
    private PlutoJson()
    {
    }

    /** Quotes a string for JSON output. */
    public static String quote(String value)
    {
        if (value == null)
        {
            return "null";
        }

        StringBuilder sb = new StringBuilder(value.length() + 16);
        sb.append('"');

        for (int i = 0; i < value.length(); ++i)
        {
            char c = value.charAt(i);

            switch (c)
            {
                case '"':
                    sb.append("\\\"");
                    break;
                case '\\':
                    sb.append("\\\\");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                default:
                    if (c < 0x20)
                    {
                        sb.append(String.format("\\u%04x", (int) c));
                    }
                    else
                    {
                        sb.append(c);
                    }
            }
        }

        sb.append('"');
        return sb.toString();
    }

    /**
     * Parses a JSON document. Objects become {@link Map}, arrays {@link List},
     * numbers {@link Double}, plus {@link String}, {@link Boolean} and null.
     */
    public static Object parse(String text)
    {
        if (text == null)
        {
            return null;
        }

        Parser parser = new Parser(text);
        Object value = parser.readValue();
        parser.skipWhitespace();
        return value;
    }

    public static String str(Object node, String fallback)
    {
        return node instanceof String ? (String) node : fallback;
    }

    public static Map<String, Object> object(Object node)
    {
        if (node instanceof Map)
        {
            @SuppressWarnings("unchecked")
            Map<String, Object> map = (Map<String, Object>) node;
            return map;
        }

        return null;
    }

    public static List<Object> array(Object node)
    {
        if (node instanceof List)
        {
            @SuppressWarnings("unchecked")
            List<Object> list = (List<Object>) node;
            return list;
        }

        return null;
    }

    public static int asInt(Object node, int fallback)
    {
        if (node instanceof Double)
        {
            return (int) Math.round((Double) node);
        }

        if (node instanceof String)
        {
            try
            {
                return Integer.parseInt(((String) node).trim());
            }
            catch (NumberFormatException ignored)
            {
                return fallback;
            }
        }

        return fallback;
    }

    public static boolean asBool(Object node, boolean fallback)
    {
        if (node instanceof Boolean)
        {
            return (Boolean) node;
        }

        if (node instanceof Double)
        {
            return ((Double) node) != 0.0D;
        }

        if (node instanceof String)
        {
            return "true".equalsIgnoreCase((String) node) || "1".equals(node);
        }

        return fallback;
    }

    private static final class Parser
    {
        private final String text;
        private int index;

        Parser(String text)
        {
            this.text = text;
        }

        void skipWhitespace()
        {
            while (index < text.length() && Character.isWhitespace(text.charAt(index)))
            {
                ++index;
            }
        }

        Object readValue()
        {
            skipWhitespace();

            if (index >= text.length())
            {
                return null;
            }

            char c = text.charAt(index);

            if (c == '{')
            {
                return readObject();
            }

            if (c == '[')
            {
                return readArray();
            }

            if (c == '"')
            {
                return readString();
            }

            if (text.startsWith("true", index))
            {
                index += 4;
                return Boolean.TRUE;
            }

            if (text.startsWith("false", index))
            {
                index += 5;
                return Boolean.FALSE;
            }

            if (text.startsWith("null", index))
            {
                index += 4;
                return null;
            }

            return readNumber();
        }

        private Map<String, Object> readObject()
        {
            Map<String, Object> map = new LinkedHashMap<String, Object>();
            ++index;
            skipWhitespace();

            if (index < text.length() && text.charAt(index) == '}')
            {
                ++index;
                return map;
            }

            while (index < text.length())
            {
                skipWhitespace();
                String key = readString();
                skipWhitespace();

                if (index < text.length() && text.charAt(index) == ':')
                {
                    ++index;
                }

                map.put(key, readValue());
                skipWhitespace();

                if (index < text.length() && text.charAt(index) == ',')
                {
                    ++index;
                    continue;
                }

                if (index < text.length() && text.charAt(index) == '}')
                {
                    ++index;
                }

                break;
            }

            return map;
        }

        private List<Object> readArray()
        {
            List<Object> list = new ArrayList<Object>();
            ++index;
            skipWhitespace();

            if (index < text.length() && text.charAt(index) == ']')
            {
                ++index;
                return list;
            }

            while (index < text.length())
            {
                list.add(readValue());
                skipWhitespace();

                if (index < text.length() && text.charAt(index) == ',')
                {
                    ++index;
                    continue;
                }

                if (index < text.length() && text.charAt(index) == ']')
                {
                    ++index;
                }

                break;
            }

            return list;
        }

        private String readString()
        {
            StringBuilder sb = new StringBuilder();
            skipWhitespace();

            if (index >= text.length() || text.charAt(index) != '"')
            {
                // Unquoted token used as a key: read until the delimiter.
                while (index < text.length())
                {
                    char c = text.charAt(index);

                    if (c == ':' || c == ',' || c == '}' || c == ']' || Character.isWhitespace(c))
                    {
                        break;
                    }

                    sb.append(c);
                    ++index;
                }

                return sb.toString();
            }

            ++index;

            while (index < text.length())
            {
                char c = text.charAt(index++);

                if (c == '"')
                {
                    break;
                }

                if (c == '\\' && index < text.length())
                {
                    char e = text.charAt(index++);

                    switch (e)
                    {
                        case 'n':
                            sb.append('\n');
                            break;
                        case 'r':
                            sb.append('\r');
                            break;
                        case 't':
                            sb.append('\t');
                            break;
                        case 'b':
                            sb.append('\b');
                            break;
                        case 'f':
                            sb.append('\f');
                            break;
                        case 'u':
                            if (index + 4 <= text.length())
                            {
                                try
                                {
                                    sb.append((char) Integer.parseInt(text.substring(index, index + 4), 16));
                                }
                                catch (NumberFormatException ignored)
                                {
                                }

                                index += 4;
                            }
                            break;
                        default:
                            sb.append(e);
                    }

                    continue;
                }

                sb.append(c);
            }

            return sb.toString();
        }

        private Object readNumber()
        {
            int start = index;

            while (index < text.length())
            {
                char c = text.charAt(index);

                if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E')
                {
                    ++index;
                }
                else
                {
                    break;
                }
            }

            if (start == index)
            {
                ++index;
                return null;
            }

            try
            {
                return Double.valueOf(Double.parseDouble(text.substring(start, index)));
            }
            catch (NumberFormatException ignored)
            {
                return null;
            }
        }
    }
}
